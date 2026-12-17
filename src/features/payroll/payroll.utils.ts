import Decimal from 'decimal.js';
import { CreationAttributes } from 'sequelize';
import { Employee } from '../employee/employee.model';
import { LoanPayment } from '../loans/loan-payment.model';
import { Loan } from '../loans/loan.model';
import { LoanService } from '../loans/loan-service';
import { ApiError } from '../../utils/api-error';

type TaxBreakDown = Array<{
  band: string;
  taxablePortion: number;
  rate: string;
  tax: number;
}>;

interface PayeProps {
  annualGross: number;
  annualPension: number;
  annualNhf: number;
  annualRentRelief: number;
}
const calculatePAYE = ({ annualGross, annualPension, annualNhf, annualRentRelief }: PayeProps) => {
  const gross = new Decimal(annualGross);
  const pension = new Decimal(annualPension);
  const nhf = new Decimal(annualNhf);
  const rentRelief = new Decimal(annualRentRelief);

  const bands = [
    { name: 'Tax-Free Threshold', limit: 800000, rate: 0.0 },
    { name: 'First Band', limit: 2200000, rate: 0.15 }, // 800k to 3m
    { name: 'Second Band', limit: 9000000, rate: 0.18 }, // 3m to 12m
    { name: 'Third Band', limit: 13000000, rate: 0.21 }, // 12m to 25m
    { name: 'Fourth Band', limit: 25000000, rate: 0.23 }, // 25m to 50m
    { name: 'Top Band', limit: Infinity, rate: 0.25 }, // Over 50m
  ];

  // 1. Taxable Income = Gross - (Pension + NHF + Rent Relief)
  let taxableIncome = gross.minus(pension).minus(nhf).minus(rentRelief);
  if (taxableIncome.lt(0)) {
    taxableIncome = new Decimal(0);
  }
  if (taxableIncome.lte(800000)) {
    return {
      annualTax: 0,
      monthlyTax: 0,
      taxableIncome: taxableIncome.toDecimalPlaces(2).toNumber(),
      taxBreakdown: [{ band: bands[0].name, taxablePortion: taxableIncome.toNumber(), rate: '0%', tax: 0 }],
    };
  }

  let totalTax = new Decimal(0);
  let remainingIncome = taxableIncome;
  const taxBreakdown: TaxBreakDown = [];

  for (const band of bands) {
    if (remainingIncome.lte(0)) {
      break;
    }

    const incomeInBand = Decimal.min(remainingIncome, band.limit);
    const taxInBand = incomeInBand.mul(band.rate);

    taxBreakdown.push({
      band: band.name,
      taxablePortion: incomeInBand.toDecimalPlaces(2).toNumber(),
      rate: `${band.rate * 100}%`,
      tax: taxInBand.toDecimalPlaces(2).toNumber(),
    });

    totalTax = totalTax.plus(taxInBand);
    remainingIncome = remainingIncome.minus(incomeInBand);
  }

  // 3. Minimum Tax Check (1% of Gross)
  const minimumTax = gross.mul(0.01);
  const finalAnnualTax = totalTax.gt(minimumTax) ? totalTax : minimumTax;

  return {
    annualTax: finalAnnualTax.toNumber(),
    monthlyTax: finalAnnualTax.div(12).toDecimalPlaces(2).toNumber(),
    taxableIncome: taxableIncome.toDecimalPlaces(2).toNumber(),
    taxBreakdown,
  };
};

/**
 * Calculates monthly or annual pension deduction
 * @param employee The employee record
 * @param rate The pension rate (default 0.08)
 */
export const calculatePension = (employee: any, rate: number = 0.08): Decimal => {
  const { annualBasicSalary, annualHousingAllowance, annualTransportAllowance } = employee;

  // Pension is calculated on (Basic + Housing + Transport)
  const pensionableIncome = new Decimal(annualBasicSalary).plus(annualHousingAllowance).plus(annualTransportAllowance);

  return pensionableIncome.mul(rate);
};

/**
 * Calculates NHF deduction
 * @param employee The employee record
 * @param rate The NHF rate (default 0.025)
 */
export const calculateNHF = (employee: any, rate: number = 0.025): Decimal => {
  return new Decimal(employee.annualBasicSalary).mul(rate);
};

const MAX_RENT_RELIEF = 500000;
export const calculateRentRelief = (rentAmount: number) => {
  const rentRelief = new Decimal(rentAmount).mul(0.2);
  return rentRelief.lessThanOrEqualTo(500000) ? rentRelief : new Decimal(MAX_RENT_RELIEF);
};

type Year = `20${number}${number}`;
type Month = `0${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}` | `1${0 | 1 | 2}`;
export type PayPeriod = `${Year}-${Month}`;

interface CalculatePayroll {
  employee: Employee;
  payrollLoans: Loan[];
  payPeriod: PayPeriod;
  pensionRate: number;
  payFactor?: number;
}

const calculatePayroll = ({ employee, payrollLoans, payPeriod, pensionRate = 0.08, payFactor = 1 }: CalculatePayroll) => {
  const { annualBasicSalary, annualHousingAllowance, annualTransportAllowance, annualLeaveAllowance, annualOtherAllowances } =
    employee;

  const basicSalary = new Decimal(annualBasicSalary).div(12).mul(payFactor);
  const housingAllowance = new Decimal(annualHousingAllowance).div(12).mul(payFactor);
  const transportAllowance = new Decimal(annualTransportAllowance).div(12).mul(payFactor);
  const leaveAllowance = new Decimal(annualLeaveAllowance).div(12).mul(payFactor);
  const otherMonthlyAllowances = new Decimal(annualOtherAllowances).div(12).mul(payFactor);

  const monthlyGross = basicSalary
    .plus(housingAllowance)
    .plus(transportAllowance)
    .plus(leaveAllowance)
    .plus(otherMonthlyAllowances);

  const annualPension = calculatePension(employee, pensionRate).mul(payFactor);
  const annualNhf = employee.nhfApplicable ? calculateNHF(employee, 0.025).mul(payFactor) : new Decimal(0);
  const monthlyPension = annualPension.div(12);
  const monthlyNhf = annualNhf.div(12);

  const annualGross = monthlyGross.mul(12).toDecimalPlaces(2).toNumber();

  const annualRentRelief = calculateRentRelief(employee.annualRentAmount).mul(payFactor);

  const { annualTax, taxBreakdown } = calculatePAYE({
    annualGross,
    annualPension: annualPension.toNumber(),
    annualNhf: annualNhf.toNumber(),
    annualRentRelief: annualRentRelief.toNumber(),
  });
  const monthlyTax = new Decimal(annualTax).div(12);

  const applicableLoansForPeriod = [] as Array<CreationAttributes<LoanPayment>>;

  let loanDeduction = new Decimal(0);
  for (const loan of payrollLoans) {
    const amount = LoanService.scheduledInstalment(loan, payPeriod);
    if (amount !== null) {
      const loanMonthlyDeduction = new Decimal(amount);
      loanDeduction = loanDeduction.plus(loanMonthlyDeduction);

      applicableLoansForPeriod.push({
        ...loan,
        amount: loanMonthlyDeduction.toDecimalPlaces(2).toNumber(),
        loanId: loan.id,
        employeeId: employee.id,
      });
    }
  }

  const statutoryDeductions = monthlyPension.plus(monthlyTax).plus(monthlyNhf);
  if (loanDeduction.gt(0) && loanDeduction.gt(monthlyGross.minus(statutoryDeductions))) {
    throw ApiError.conflict(`Scheduled loan instalments exceed available pay for employee ${employee.id}.`);
  }
  const totalDeductions = statutoryDeductions.plus(loanDeduction);
  const netSalary = monthlyGross.minus(totalDeductions);

  const result = {
    payroll: {
      basicSalary: basicSalary.toDecimalPlaces(2).toNumber(),
      grossSalary: monthlyGross.toDecimalPlaces(2).toNumber(),
      housingAllowance: housingAllowance.toDecimalPlaces(2).toNumber(),
      transportAllowance: transportAllowance.toDecimalPlaces(2).toNumber(),
      leaveAllowance: leaveAllowance.toDecimalPlaces(2).toNumber(),
      otherAllowance: otherMonthlyAllowances.toDecimalPlaces(2).toNumber(),
      pensionDeduction: annualPension.div(12).toDecimalPlaces(2).toNumber(),
      nhfDeduction: annualNhf.div(12).toDecimalPlaces(2).toNumber(),
      payeDeduction: monthlyTax.toDecimalPlaces(2).toNumber(),
      loanDeduction: loanDeduction.toDecimalPlaces(2).toNumber(),
      rentRelief: annualRentRelief.div(12).toDecimalPlaces(2).toNumber(),
    },
    totalAllowances: housingAllowance
      .plus(transportAllowance)
      .plus(leaveAllowance)
      .plus(otherMonthlyAllowances)
      .toDecimalPlaces(2)
      .toNumber(),
    netSalary: netSalary.toDecimalPlaces(2).toNumber(),
    taxBreakdown,
    annualGross,
    applicableLoansForPeriod,
  };

  return result;
};

export { calculatePayroll };

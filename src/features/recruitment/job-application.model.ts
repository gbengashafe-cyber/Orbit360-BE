import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { db } from '../../db';

export const JOB_APPLICATION_STATUS = [
  'applied',
  'under_review',
  'interview_scheduled',
  'interviewed',
  'offered',
  'hired',
  'rejected',
] as const;

export class JobApplication extends Model<InferAttributes<JobApplication>, InferCreationAttributes<JobApplication>> {
  declare id: CreationOptional<number>;
  job_posting_id!: number;
  applicant_id!: number;
  applied_date!: Date;
  declare status: CreationOptional<(typeof JOB_APPLICATION_STATUS)[number]>;
  declare interview_date: CreationOptional<Date>;
  declare interview_notes: CreationOptional<string>;
  declare rating: CreationOptional<number>;
  applicant_name!: string;
  applicant_email!: string;
  applicant_phone!: string;
  resume_url!: string;
  cover_letter!: string;
  salary_expectation!: number;
}

JobApplication.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    job_posting_id: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    applicant_id: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    applied_date: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    status: {
      type: DataTypes.ENUM(...JOB_APPLICATION_STATUS),
      defaultValue: 'applied',
    },
    interview_date: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    interview_notes: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    rating: {
      type: DataTypes.INTEGER,
      allowNull: true,
      validate: { min: 1, max: 5 },
    },
    // Denormalized fields for backward compatibility
    applicant_name: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    applicant_email: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    applicant_phone: {
      type: DataTypes.STRING(20),
      allowNull: true,
    },
    resume_url: {
      type: DataTypes.STRING(500),
      allowNull: true,
    },
    cover_letter: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    salary_expectation: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: true,
    },
  },
  {
    sequelize: db,
    modelName: 'JobApplication',
    tableName: 'job_applications',
  },
);

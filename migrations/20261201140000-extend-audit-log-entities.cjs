module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(
      "ALTER TABLE audit_logs MODIFY entity ENUM('User','company','employee','Leave','JobPosting','Onboarding','AppraisalCycle','Appraisal','Complaint','Goal','LeaveBalance','JobApplication','Exit','Applicant','department','LeaveType','jobRole','loanType','Notification','HRFolder','HRDocument','DisciplinaryCase','DisciplinaryEvidence','DisciplinarySLA') NOT NULL",
    );
  },
  async down(queryInterface) {
    await queryInterface.sequelize.query(
      "ALTER TABLE audit_logs MODIFY entity ENUM('User','company','employee','Leave','JobPosting','Onboarding','AppraisalCycle','Appraisal','Complaint','Goal','LeaveBalance','JobApplication','Exit','Applicant','department','LeaveType','jobRole','loanType','Notification','HRFolder','HRDocument') NOT NULL",
    );
  },
};

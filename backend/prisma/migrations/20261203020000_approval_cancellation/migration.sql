ALTER TABLE "ApprovalRequest" DROP CONSTRAINT "ApprovalRequest_status_check";
ALTER TABLE "ApprovalRequest" ADD CONSTRAINT "ApprovalRequest_status_check" CHECK ("status" IN ('PENDING','APPROVED','REJECTED','CANCELLED'));

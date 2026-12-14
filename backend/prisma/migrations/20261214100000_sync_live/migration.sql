-- AlterTable
ALTER TABLE "CareCircle" ADD COLUMN     "changeSeq" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "IdempotencyKey" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "status" INTEGER NOT NULL,
    "response" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IdempotencyKey_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "IdempotencyKey_createdAt_idx" ON "IdempotencyKey"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "IdempotencyKey_userId_key_key" ON "IdempotencyKey"("userId", "key");

-- Change counter: any change to a circle or anything in it bumps CareCircle.changeSeq,
-- so phones can ask "anything new since N?" cheaply.
CREATE OR REPLACE FUNCTION careconnect_bump_circle() RETURNS trigger AS $$
BEGIN
  UPDATE "CareCircle" SET "changeSeq" = "changeSeq" + 1
  WHERE "id" = COALESCE(
    CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE NEW."circleId" END,
    CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD."circleId" END
  );
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION careconnect_bump_self() RETURNS trigger AS $$
BEGIN
  IF NEW."changeSeq" = OLD."changeSeq" AND ROW(NEW.*) IS DISTINCT FROM ROW(OLD.*) THEN
    NEW."changeSeq" := OLD."changeSeq" + 1;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "CareCircle_bump_self" BEFORE UPDATE ON "CareCircle" FOR EACH ROW EXECUTE FUNCTION careconnect_bump_self();
CREATE TRIGGER "CareShift_bump" AFTER INSERT OR UPDATE OR DELETE ON "CareShift" FOR EACH ROW EXECUTE FUNCTION careconnect_bump_circle();
CREATE TRIGGER "TaskEvent_bump" AFTER INSERT OR UPDATE OR DELETE ON "TaskEvent" FOR EACH ROW EXECUTE FUNCTION careconnect_bump_circle();
CREATE TRIGGER "TaskSeries_bump" AFTER INSERT OR UPDATE OR DELETE ON "TaskSeries" FOR EACH ROW EXECUTE FUNCTION careconnect_bump_circle();
CREATE TRIGGER "HandoffNote_bump" AFTER INSERT OR UPDATE OR DELETE ON "HandoffNote" FOR EACH ROW EXECUTE FUNCTION careconnect_bump_circle();
CREATE TRIGGER "EmergencyContact_bump" AFTER INSERT OR UPDATE OR DELETE ON "EmergencyContact" FOR EACH ROW EXECUTE FUNCTION careconnect_bump_circle();
CREATE TRIGGER "CircleMember_bump" AFTER INSERT OR UPDATE OR DELETE ON "CircleMember" FOR EACH ROW EXECUTE FUNCTION careconnect_bump_circle();
CREATE TRIGGER "CircleInvite_bump" AFTER INSERT OR UPDATE OR DELETE ON "CircleInvite" FOR EACH ROW EXECUTE FUNCTION careconnect_bump_circle();
CREATE TRIGGER "ShoppingItem_bump" AFTER INSERT OR UPDATE OR DELETE ON "ShoppingItem" FOR EACH ROW EXECUTE FUNCTION careconnect_bump_circle();
CREATE TRIGGER "Document_bump" AFTER INSERT OR UPDATE OR DELETE ON "Document" FOR EACH ROW EXECUTE FUNCTION careconnect_bump_circle();

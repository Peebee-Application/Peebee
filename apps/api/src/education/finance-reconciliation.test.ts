import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createClient } from "@libsql/client/node";
import { splitSqlStatements } from "../db/split-sql.js";

test("historical Learn reconciliation reports review candidates without mutating data or returning identities", async () => {
  const db = createClient({ url:"file::memory:" });
  try {
    await db.executeMultiple(`
      CREATE TABLE edu_enrollments(status,price_paid_ugx,environment);
      CREATE TABLE edu_fee_invoices(id,paid_ugx);
      CREATE TABLE edu_fee_payments(invoice_id,amount_ugx,environment);
      CREATE TABLE learn_transactions(id,buyer_id,creator_id,gross_amount,creator_net,status,payment_method);
      CREATE TABLE wallet_ledger(id,user_id,amount,type,environment);
      CREATE TABLE learn_creator_wallets(user_id,available_balance);
      CREATE TABLE learn_payout_requests(user_id,amount,status);
      INSERT INTO edu_enrollments VALUES ('pending',0,'live'),('active',20,'sandbox');
      INSERT INTO edu_fee_invoices VALUES ('i',50);
      INSERT INTO edu_fee_payments VALUES ('i',30,'live'),('i',20,'sandbox');
      INSERT INTO learn_transactions VALUES ('t','b','p',100,90,'completed','wallet'),('bad','b','p',50,45,'completed','card');
      INSERT INTO wallet_ledger VALUES ('wl_t','b',-100,'order_payment','live');
      INSERT INTO learn_creator_wallets VALUES ('p',125);
      INSERT INTO learn_payout_requests VALUES ('p',10,'paid');
    `);
    const sql=readFileSync(new URL("../../../../docs/learn-finance-reconciliation.sql",import.meta.url),"utf8");
    const statements=splitSqlStatements(sql);
    const before=Number((await db.execute("SELECT total_changes() AS n")).rows[0].n);
    const results=[];
    for(const statement of statements){
      assert.match(statement.trim(),/^(SELECT|WITH)\b/i);
      const { rows, columns }=await db.execute(statement);
      assert.equal(columns.length,3);
      assert.equal(rows.length,1);
      results.push([Number(rows[0][1]),Number(rows[0][2])]);
    }
    assert.deepEqual(results,[[1,0],[1,20],[1,20],[1,50],[1,45]]);
    assert.equal(Number((await db.execute("SELECT total_changes() AS n")).rows[0].n),before);
  } finally { db.close(); }
});

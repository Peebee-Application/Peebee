// Synthetic operator approvals for isolated integration databases only.
import type { Client } from "@libsql/client/node";
import { evidenceKeys,type LiveProduct } from "./authorization.js";
export async function seedSyntheticAuthorization(client:Client,product:LiveProduct){
 const evidence=JSON.stringify(Object.fromEntries(evidenceKeys.map(k=>[k,"synthetic-test-reference"])));
 await client.execute({sql:`INSERT INTO sacco_live_authorizations(id,product,evidence,proposed_by,status,approved_by,approved_at)
 VALUES(?,?,?,'synthetic-proposer','approved','synthetic-approver',datetime('now'))`,args:["test-"+product,product,evidence]});
}

export type CircleCashConfig={enabled:boolean;maxCashUgx:number;allowCorrections:boolean};
export type CircleCashRecordInput={amountUgx:number;handoverReference:string;note:string;idempotencyKey:string};
export type CircleCashCorrectionInput={deltaUgx:number;referenceEntryId:string;note:string;idempotencyKey:string};
export type CircleCashEntry={id:string;kind:"record"|"correction";delta_ugx:number;reference_entry_id:string|null;handover_reference:string|null;note:string;created_at:string;decision:"confirmed"|"rejected"|null;member_id?:string;submitted_by?:string};
export type CircleCashStatement={entries:CircleCashEntry[];former:boolean;environment:"live"|"sandbox";officer:boolean;confirmedTotalUgx:number;recordedPendingUgx:number;label:string};
export type CircleCashSnapshot={id:string;period:string;counted_ugx:number;confirmed_records_ugx:number;pending_records_ugx:number;pending_count:number;discrepancy_ugx:number;note:string;created_at:string};
export type CircleCashReceipt={id:string;state:"recorded"|"confirmed"|"rejected";replay:boolean};

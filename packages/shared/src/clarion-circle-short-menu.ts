export type CircleShortIntent={id:string;kind:"shares"|"repayment"|"loan";amount:number;shares:number;loanId:string|null;expiresAt:number;requestKey:string};
export type CircleShortScreen={text:string;actions:{choice:string;label:string}[];amountInput:boolean;terminal:boolean;intentId?:string;reviewUrl?:string};
export type CircleShortResponse={sessionId:string;nextSequence:number;expiresAt:number;screen:CircleShortScreen};
export type CircleSmsTemplate="payment_update"|"loan_update"|"meeting_reminder"|"circle_action";
export type CircleChannelConfig={schemaReady:boolean;environment:"sandbox"|"live";shortMenuEnabled:boolean;smsPreviewEnabled:boolean;ttlSeconds:number;ussdTransportReady:false;smsProvider:"simulator"|"africas_talking"|"twilio";smsCredentialsPresent:boolean;smsDeliveryVerified:false};

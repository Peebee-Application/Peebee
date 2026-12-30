export interface UssdCopy {
  enterPin: string;
  pinLocked: string;
  wrongPin: string;
  noAccount: string;
  noPinSet: string;
  pickGroup: string;
  mainTitle: string;
  menuPassbook: string;
  menuConfirm: string;
  menuCashbook: string;
  menuSaveRepay: string;
  menuSettings: string;
  menuExit: string;
  back: string;
  exitMsg: string;
  invalidInput: string;
  enterAmount: string;
  cbSpend: string;
  cbSale: string;
  cbHome: string;
  cbNet: string;
  cbSaved: string;
  noPendingConfirm: string;
  confirmEntry: string;
  disputeEntry: string;
  confirmDone: string;
  disputeDone: string;
  declareCashSaving: string;
  declareExtRepay: string;
  pendingLogged: string;
  langTitle: string;
  langSaved: string;
  sessionExpired: string;
}

const EN: UssdCopy = {
  enterPin: "Peebee Clarion\nEnter your 4-digit PIN:",
  pinLocked: "PIN locked. Try again later or reset in Peebee app.",
  wrongPin: "Wrong PIN. Try again:",
  noAccount: "No verified Peebee account for this number.",
  noPinSet: "Set your USSD PIN in the Peebee app first.",
  pickGroup: "Select group:",
  mainTitle: "Clarion",
  menuPassbook: "My Passbook",
  menuConfirm: "Confirm/Dispute",
  menuCashbook: "Daily Cashbook",
  menuSaveRepay: "Save / Repay",
  menuSettings: "Language & Info",
  menuExit: "Exit",
  back: "0. Back",
  exitMsg: "Session ended. No funds moved.",
  invalidInput: "Invalid choice. Try again:",
  enterAmount: "Enter UGX amount:",
  cbSpend: "1. Business spend",
  cbSale: "2. Sale / Income",
  cbHome: "3. Household use",
  cbNet: "4. Month net",
  cbSaved: "Saved to cashbook.",
  noPendingConfirm: "No pending entries to confirm.",
  confirmEntry: "1. Confirm",
  disputeEntry: "2. Dispute",
  confirmDone: "Confirmed. Thank you.",
  disputeDone: "Dispute recorded for review.",
  declareCashSaving: "1. Cash saving claim",
  declareExtRepay: "2. Ext loan repay claim",
  pendingLogged: "Pending officer review. No wallet debited.",
  langTitle: "Choose language:",
  langSaved: "Language updated.",
  sessionExpired: "Session expired. Please dial again.",
};

const LG: Partial<UssdCopy> = {
  enterPin: "Peebee Clarion\nYingiza PIN yo:",
  wrongPin: "PIN si ntuufu. Gezaako nate:",
  menuPassbook: "Passbook yange",
  menuConfirm: "Kakasa / Wakanya",
  menuCashbook: "Ekitabo ky'ensimbi",
  menuSaveRepay: "Tereka / Sasula",
  menuSettings: "Olulimi",
  back: "0. Ddayo",
  enterAmount: "Yingiza omuwendo (UGX):",
  cbSpend: "1. Bye sasudde (bizinensi)",
  cbSale: "2. Bye ntunze",
  cbHome: "3. Eby'awaka",
  cbNet: "4. Ebisigadde",
  cbSaved: "Kiwandiikiddwa.",
  confirmDone: "Kikakasiddwa. Weebale.",
  disputeDone: "Okwemulugunya kuwandiikiddwa.",
  langTitle: "Londa olulimi:",
  langSaved: "Olulimi lukyusiddwa.",
};

const NYN: Partial<UssdCopy> = {
  enterPin: "Peebee Clarion\nTaamu PIN yaawe:",
  wrongPin: "PIN tiyehikire. Gyezaho obundi:",
  menuPassbook: "Passbook yangye",
  menuConfirm: "Hamya / Hakaana",
  menuCashbook: "Ekitabo kya sente",
  menuSaveRepay: "Biika / Shashura",
  menuSettings: "Orurimi",
  back: "0. Garuka",
  enterAmount: "Taamu sente (UGX):",
  cbSpend: "1. Ebyashashwirwe",
  cbSale: "2. Ebyatungirwe",
  cbHome: "3. Eby'omuka",
  cbNet: "4. Ebisigaire",
  cbSaved: "Kyahandiikwa.",
  confirmDone: "Kyahamywa. Webare.",
  langTitle: "Toorana orurimi:",
};

const LUO: Partial<UssdCopy> = {
  enterPin: "Peebee Clarion\nKet PIN ni:",
  wrongPin: "PIN pe atir. Tem doki:",
  menuPassbook: "Passbook mera",
  menuConfirm: "Mok / Kwer",
  menuCashbook: "Buk me cente",
  menuSaveRepay: "Gwok / Cul",
  menuSettings: "Leb",
  back: "0. Dok cen",
  enterAmount: "Ket wel cente (UGX):",
  cbSaved: "Kicoyo i buk.",
  confirmDone: "Kimoko. Apwoyo.",
};

const TEO: Partial<UssdCopy> = {
  enterPin: "Peebee Clarion\nKibwa PIN kon:",
  wrongPin: "PIN mam ebeit. Kitem bobo:",
  menuPassbook: "Passbook ka",
  menuConfirm: "Itogog / Apeg",
  menuCashbook: "Ekitabo ka isirigin",
  menuSaveRepay: "Ibwok / Itac",
  menuSettings: "Angajep",
  back: "0. Bongo",
  enterAmount: "Kibwa isirigin (UGX):",
  cbSaved: "Ewadiikitai.",
  confirmDone: "Itogogitai. Eyalama.",
};

const DICTS: Record<string, Partial<UssdCopy>> = { en: EN, lg: LG, nyn: NYN, luo: LUO, teo: TEO };

export const LOCALE_LABELS: Record<string, string> = {
  en: "English",
  lg: "Luganda",
  nyn: "Runyankole",
  luo: "Luo",
  teo: "Ateso",
  lgg: "Lugbara",
};

export function getUssdCopy(locale: string): UssdCopy {
  return { ...EN, ...(DICTS[locale] ?? {}) };
}

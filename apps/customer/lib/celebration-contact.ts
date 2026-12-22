import { contactPicker, firstContact } from "./wallet-contact";

type RawContact = { name?: string[]; tel?: string[]; email?: string[] };
type NativeContactPicker = { isPluginAvailable?: (name:string)=>boolean; nativePromise?: (plugin:string,method:string,options: object)=>Promise<{contact?:RawContact}> };
function nativePicker(): NativeContactPicker | undefined {
  if(typeof window==="undefined")return;
  const bridge=(window as unknown as {Capacitor?: NativeContactPicker}).Capacitor;
  if(bridge?.isPluginAvailable?.("PeebeePhoneBook")&&bridge.nativePromise)return bridge;
}
export function canPickGuestContact() {return !!nativePicker()||!!contactPicker();}
export async function pickGuestContact() {
  const bridge=nativePicker();
  if(bridge?.nativePromise) return firstContact((await bridge.nativePromise("PeebeePhoneBook","pick",{})).contact);
  const picker=contactPicker();
  return picker ? firstContact((await picker.select(["name","tel","email"],{multiple:false}))[0]) : null;
}

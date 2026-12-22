import assert from "node:assert/strict";
import test from "node:test";
import { canPickGuestContact, pickGuestContact } from "./celebration-contact.js";

test("selects only a single name, phone and email in browser or native picker, without requesting extra data", async () => {
  const originalWindow=Object.getOwnPropertyDescriptor(globalThis,"window");
  const originalNavigator=Object.getOwnPropertyDescriptor(globalThis,"navigator");
  function reset(name:string,descriptor?:PropertyDescriptor) {
    if(descriptor)Object.defineProperty(globalThis,name,descriptor);
    else Reflect.deleteProperty(globalThis,name);
  }
  try {
    Object.defineProperty(globalThis,"window",{configurable:true,value:{}});
    Object.defineProperty(globalThis,"navigator",{configurable:true,value:{}});
    assert.equal(canPickGuestContact(),false);
    assert.equal(await pickGuestContact(),null);
    const raw={name:[" Example "],tel:["+256700000001","+256700000002"]};
    Object.defineProperty(globalThis,"window",{configurable:true,value:{ContactsManager:function(){}}});
    Object.defineProperty(globalThis,"navigator",{configurable:true,value:{contacts:{select:async(props:string[],options:object)=>{
      assert.deepEqual(props,["name","tel","email"]);assert.deepEqual(options,{multiple:false});return [raw];
    }}}});
    assert.equal(canPickGuestContact(),true);
    assert.deepEqual(await pickGuestContact(),{name:"Example",phone:"+256700000001",email:""});
    Object.defineProperty(globalThis,"navigator",{configurable:true,value:{contacts:{select:async()=>[{name:["Email Guest"],email:["guest@example.test"]}]}}});
    assert.deepEqual(await pickGuestContact(),{name:"Email Guest",phone:"",email:"guest@example.test"});
    Object.defineProperty(globalThis,"window",{configurable:true,value:{Capacitor:{
      isPluginAvailable:(name:string)=>name==="PeebeePhoneBook",
      nativePromise:async(name:string,method:string,options:object)=>{assert.equal(name,"PeebeePhoneBook");assert.equal(method,"pick");assert.deepEqual(options,{});return {contact:raw};}
    }}});
    assert.equal(canPickGuestContact(),true);
    assert.deepEqual(await pickGuestContact(),{name:"Example",phone:"+256700000001",email:""});
  } finally { reset("window",originalWindow);reset("navigator",originalNavigator); }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createAccess,ownsFile,normalizeEmail} from '../lib/access.js';

test('only invited, email-verified identities can be bound; revocation checks current membership',async()=>{
  const email='invite@example.test', ownerEmail='owner@example.test';
  let active=true,bound=null,user=null,loggedOut=false,authCalls=0;
  const auth={
    getSession:async()=>({data:{user}}),
    emailOtp:{sendVerificationOtp:async({type})=>{assert.equal(type,'sign-in');authCalls++;return {};}},
    signIn:{emailOtp:async()=>{authCalls++;return {data:{user}};}},
    signOut:async()=>{loggedOut=true;},
  };
  const invites={
    isAllowed:async e=>e===email&&active,
    hasAccess:async(id,e)=>e===email&&active&&bound===id,
    bind:async(e,id)=>{if(e!==email||!active||bound&&bound!==id)return false;bound=id;return true;},
  };
  const access=createAccess({auth,invites,ownerId:'owner',ownerEmail});
  await access.sendCode('stranger@example.test');assert.equal(authCalls,0);
  assert.equal(await access.verifyCode('stranger@example.test','123456'),false);assert.equal(authCalls,0);
  await access.sendCode(email);assert.equal(authCalls,1);
  user={id:'first',email,emailVerified:false};
  assert.equal(await access.verifyCode(email,'123456'),false);assert.equal(loggedOut,true);
  user.emailVerified=true;
  assert.equal(await access.verifyCode(email,'123456'),true);
  assert.deepEqual(await access.viewer(),{role:'uploader',fileOwnerId:'first'});
  user.id='another';
  assert.equal(await access.verifyCode(email,'123456'),false);
  user.id='first';active=false;
  assert.equal(await access.viewer(),null);
  user={id:'owner',email:ownerEmail,emailVerified:true};
  assert.deepEqual(await access.viewer(),{role:'owner',fileOwnerId:null});
});
test('original owner retains legacy rows without granting uploader access to them',()=>{
  assert.ok(ownsFile({role:'owner',fileOwnerId:null},{owner_id:null}));
  assert.equal(ownsFile({role:'uploader',fileOwnerId:'user-1'},{owner_id:null}),false);
  assert.equal(ownsFile({role:'owner',fileOwnerId:null},{owner_id:'user-1'}),false);
  assert.equal(normalizeEmail(' B@EXAMPLE.COM '),'b@example.com');
});

test('public shelf activation requires verified matching email and uses a separate opaque URL',async()=>{
  const {createShelfAccess}=await import('../lib/access.js');
  let publicSignup=false,active=true,codeAllowed=false,sent=0,verified=null;
  const saved=new Map(),email='person@example.test';
  const shelfPath='/s/5fd725d3-27c6-4197-a4cf-3a0ed07f520e';
  const access=createShelfAccess({
    ownerId:'owner',ownerEmail:'owner@example.test',
    auth:{getSession:async()=>({data:{user:verified}}),signOut:async()=>{},
      emailOtp:{sendVerificationOtp:async()=>{sent++;return {};}},
      signIn:{emailOtp:async()=>({data:{user:verified}})}},
    shelves:{publicSignup:async()=>publicSignup,isExistingInvite:async()=>false,allowCode:async()=>codeAllowed,
      byAccount:async id=>saved.get(id),createVerified:async id=>{if(!publicSignup)return false;saved.set(id,{active,public_id:shelfPath.slice(3)});return true;}}
  });
  await access.sendCode(email);assert.equal(sent,0);
  publicSignup=true;
  await access.sendCode(email);assert.equal(sent,0);
  codeAllowed=true;await access.sendCode(email);assert.equal(sent,1);
  verified={id:'person',email,emailVerified:false};
  assert.equal(await access.verifyCode(email,'123456'),false);
  verified.emailVerified=true;
  assert.equal(await access.verifyCode('different@example.test','123456'),false);
  assert.equal(await access.verifyCode(email,'123456'),true);
  assert.deepEqual(await access.viewer(),{role:'uploader',fileOwnerId:'person',shelfPath});
  verified={id:'owner',email:'owner@example.test',emailVerified:true};
  assert.equal((await access.viewer()).shelfPath,'/');
});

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

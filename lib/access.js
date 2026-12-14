export function normalizeEmail(value){
  if(typeof value!=='string')return '';
  const email=value.trim().toLowerCase();
  return email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)?email:'';
}
export function ownsFile(viewer,row){
  return Boolean(viewer&&row&&(row.owner_id??null)===(viewer.fileOwnerId??null));
}
export function createAccess({auth,ownerId,ownerEmail,invites}){
  const owner={role:'owner',fileOwnerId:null};
  const available=async email=>email===ownerEmail||await invites.isAllowed(email);
  return {
    async viewer(){
      const {data}=await auth.getSession();
      const user=data?.user;
      if(user?.id===ownerId)return owner;
      if(!user?.id||user.emailVerified!==true)return null;
      return await invites.hasAccess(user.id,normalizeEmail(user.email))?{role:'uploader',fileOwnerId:user.id}:null;
    },
    async sendCode(email){
      if(!await available(email))return;
      const {error}=await auth.emailOtp.sendVerificationOtp({email,type:'sign-in'});
      if(error)throw new Error('Sign-in code could not be sent');
    },
    async verifyCode(email,otp){
      if(!await available(email))return false;
      const {data,error}=await auth.signIn.emailOtp({email,otp});
      if(error)return false;
      const user=data?.user;
      if(email===ownerEmail&&user?.id===ownerId)return true;
      if(email!==ownerEmail&&user?.id&&user.emailVerified===true&&normalizeEmail(user.email)===email){
        if(await invites.bind(email,user.id))return true;
      }
      await auth.signOut();
      return false;
    },
    async logout(){await auth.signOut();}
  };
}

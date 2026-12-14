import page from '../../lib/page.generated.js';
import {createHandler} from '../../lib/handler.js';
import {getAuth,getStore} from '../../lib/supabase.js';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const handler=createHandler({page,getAuth,getStore});
export {handler as GET,handler as HEAD,handler as POST,handler as PUT,handler as PATCH,handler as DELETE};

import page from '../../lib/page.generated.js';
import {createHandler} from '../../lib/handler.js';
import {getAuth,getStore} from '../../lib/neon.js';
import {blobUpload} from '../../lib/blob-upload.js';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const handler=createHandler({page,getAuth,getStore,blobUpload});
export {handler as GET,handler as HEAD,handler as POST,handler as PUT,handler as PATCH,handler as DELETE};

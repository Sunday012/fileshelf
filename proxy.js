// Old links land on the sign-in screen; the one-time code is verified by POST.
export function proxy(request){return Response.redirect(new URL('/manage?login=expired',request.url),303);}
export const config={matcher:'/auth/callback'};

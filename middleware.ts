import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const isPublic = pathname === '/login' || pathname === '/auth/callback' || pathname === '/auth/signout';
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    if (isPublic) return NextResponse.next();
    return NextResponse.redirect(new URL('/login?setup=supabase', request.url));
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookies) => {
        cookies.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookies.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user && !isPublic) {
    const target = new URL('/login', request.url);
    target.searchParams.set('next', pathname);
    const destination = NextResponse.redirect(target);
    response.cookies.getAll().forEach(cookie => destination.cookies.set(cookie));
    return destination;
  }
  if (user && (pathname === '/login' || pathname === '/admin' || pathname.startsWith('/admin/'))) {
    const target = NextResponse.redirect(new URL('/workspace', request.url));
    response.cookies.getAll().forEach(cookie => target.cookies.set(cookie));
    return target;
  }
  return response;
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'] };

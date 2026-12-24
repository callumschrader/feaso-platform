/** Test helper: stands in for next/navigation while a test renders a page on the server. */
export const nav = { pathname: "/" };

export const usePathname = () => nav.pathname;
export const useRouter = () => ({ push: () => {}, refresh: () => {}, replace: () => {}, prefetch: () => {} });
export const useSearchParams = () => new URLSearchParams();
export const notFound = () => {
  throw new Error("notFound");
};
export const redirect = () => {
  throw new Error("redirect");
};

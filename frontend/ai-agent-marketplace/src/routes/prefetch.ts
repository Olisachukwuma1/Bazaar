const loaders = {
  '/marketplace': () => import('../pages/Marketplace').then((m) => ({ default: m.Marketplace })),
  '/dashboard': () => import('../pages/Dashboard').then((m) => ({ default: m.Dashboard })),
  '/create-job': () => import('../pages/CreateJob').then((m) => ({ default: m.CreateJob })),
  '/register-agent': () => import('../pages/RegisterAgent').then((m) => ({ default: m.RegisterAgent })),
  '/dispute': () => import('../pages/Dispute').then((m) => ({ default: m.Dispute })),
  '/resolver': () => import('../pages/ResolverDashboard').then((m) => ({ default: m.ResolverDashboard })),
  '/admin': () => import('../pages/AdminConsole').then((m) => ({ default: m.AdminConsole })),
  '/verifier': () => import('../pages/VerifierConsole').then((m) => ({ default: m.VerifierConsole })),
};

type Path = keyof typeof loaders;
const pending = new Map<Path, Promise<unknown>>();

export function loadPrimaryRoute<P extends Path>(path: P): ReturnType<(typeof loaders)[P]> {
  let request = pending.get(path);
  if (!request) {
    request = loaders[path]().catch((error: unknown) => {
      pending.delete(path);
      throw error;
    });
    pending.set(path, request);
  }
  return request as ReturnType<(typeof loaders)[P]>;
}

export function prefetchPrimaryRoute(path: Path) {
  void loadPrimaryRoute(path).catch(() => {});
}
import { Link } from 'react-router-dom';

export function LandingFooter() {
  return (
    <footer className="border-t border-neutral-800 py-8 text-sm text-neutral-300">
      <div className="mx-auto flex max-w-[1200px] flex-col gap-3 px-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-6">
        <span className="font-medium">© {new Date().getFullYear()} Votality</span>
        <nav aria-label="Enlaces del pie de página" className="flex flex-wrap items-center gap-x-4">
          <a href="#flujo" className="py-3 hover:text-white hover:underline">Cómo funciona</a>
          <a href="#videos-demostracion" className="py-3 hover:text-white hover:underline">Videos</a>
          <a href="#planes" className="py-3 hover:text-white hover:underline">Planes</a>
          <Link to="/terminos" className="py-3 hover:text-white hover:underline">Términos y privacidad</Link>
        </nav>
      </div>
    </footer>
  );
}

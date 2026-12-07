import { Link } from 'react-router-dom';
import { Seal } from '../components/Seal.tsx';

export default function NotFound() {
  return (
    <div className="mx-auto max-w-[1240px] px-5 py-20 grid md:grid-cols-[1fr_16rem] gap-10 items-center">
      <div>
        <h1 className="t-display text-[clamp(2.6rem,7vw,5rem)]">No door here.</h1>
        <p className="text-fog text-lg mt-5 max-w-lg">This address does not lead anywhere. The Judges' Door does.</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link to="/try" className="btn btn-primary">
            Walk through the Judges' Door
          </Link>
          <Link to="/" className="btn">
            Home
          </Link>
        </div>
      </div>
      <Seal bits={0} verdict="deny" className="w-full max-w-[16rem] h-auto" />
    </div>
  );
}

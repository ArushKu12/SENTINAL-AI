import { Link } from 'react-router-dom';

import { Empty } from '../components/ui';

export function NotFound() {
  return (
    <Empty title="Page not found">
      <Link to="/" className="text-brand">
        Back to overview
      </Link>
    </Empty>
  );
}

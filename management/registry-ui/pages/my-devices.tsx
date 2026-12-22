import { DevicesPage } from './portal/devices';
import { useCurrentUser } from '@/lib/auth';

export default function MyDevicesPage() {
  const { user, loading } = useCurrentUser();
  return <DevicesPage adminMode adminUser={user} adminLoading={loading} />;
}

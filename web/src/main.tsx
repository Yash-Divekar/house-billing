import { render } from 'preact';
import './styles.css';
import { loadShots } from './api/shots';
import { init, loaded, loggedIn } from './api/store';
import { BillPage } from './screens/Bill';
import { Bills, SendBills } from './screens/Bills';
import { Flat, Flats, PastTenant, PastTenants } from './screens/Flats';
import { Home } from './screens/Home';
import { Login } from './screens/Login';
import { MoveIn, MoveOut } from './screens/Move';
import { EditFlats, Messages, Settings } from './screens/Settings';
import { Walk } from './screens/Walk';
import { Toast } from './ui/components';
import { match, route } from './ui/router';

function Screen() {
  const r = route.value;
  let m;
  if ((m = match('/walk/:month', r))) return <Walk month={m.month} />;
  if ((m = match('/walk/:month/:unit', r))) return <Walk month={m.month} unitId={m.unit} />;
  if (match('/bills', r)) return <Bills />;
  if ((m = match('/bills/:month', r))) return <Bills month={m.month} />;
  if ((m = match('/bills/:month/send', r))) return <SendBills month={m.month} />;
  if ((m = match('/bill/:id', r))) return <BillPage id={m.id} />;
  if (match('/flats', r)) return <Flats />;
  if ((m = match('/flat/:id', r))) return <Flat id={m.id} />;
  if ((m = match('/movein/:unit', r))) return <MoveIn unitId={m.unit} />;
  if ((m = match('/moveout/:id', r))) return <MoveOut id={m.id} />;
  if (match('/past', r)) return <PastTenants />;
  if ((m = match('/past/:id', r))) return <PastTenant id={m.id} />;
  if (match('/settings', r)) return <Settings />;
  if (match('/settings/flats', r)) return <EditFlats />;
  if (match('/settings/messages', r)) return <Messages />;
  return <Home />;
}

function App() {
  if (!loaded.value) return null;
  return (
    <>
      {/* Keyed by route so each page gets fresh state (and fresh ids) when the URL changes. */}
      {loggedIn.value ? <Screen key={route.value} /> : <Login />}
      <Toast />
    </>
  );
}

void loadShots().then(init);
render(<App />, document.getElementById('app')!);

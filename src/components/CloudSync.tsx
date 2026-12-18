import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react';
import { api, ApiError, auth, getServer, setServer, setSlowHandler, syncState } from '../lib/api';
import { buildSnapshot, replaceAllData } from '../lib/backup';
import { ask } from './Dialog';
import { Card, Field, inputCls, btnPrimary, btnGhost, btnDanger } from './ui';

type Flash = (text: string, ok?: boolean) => void;

const fmtDateTime = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export default function CloudSync({ flash }: { flash: Flash }) {
  const user = useSyncExternalStore(auth.subscribe, () => auth.user);
  const [busy, setBusy] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);

  useEffect(() => setSlowHandler(setSlow), []);

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      flash(e instanceof Error ? e.message : 'Erro inesperado.', false);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card title="Conta na nuvem">
      {user ? <LoggedIn user={user} busy={busy} run={run} flash={flash} /> : <LoginForm busy={busy} run={run} flash={flash} />}
      {busy && (
        <p className="mt-3 text-xs text-zinc-400" role="status">
          {busy}…{slow && ' O servidor gratuito estava dormindo e pode levar até 1 minuto para acordar.'}
        </p>
      )}
    </Card>
  );
}

type RunFn = (label: string, fn: () => Promise<void>) => Promise<void>;

function LoginForm({ busy, run, flash }: { busy: string | null; run: RunFn; flash: Flash }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [server, setServerInput] = useState(getServer());
  const [showServer, setShowServer] = useState(false);

  function submit(e: FormEvent) {
    e.preventDefault();
    setServer(server);
    run(mode === 'login' ? 'Entrando' : 'Criando conta', async () => {
      if (mode === 'login') await api.login(email, password);
      else await api.register(name, email, password);
      setPassword('');
      flash(mode === 'login' ? 'Conectado. Use "Baixar da nuvem" ou "Enviar para a nuvem".' : 'Conta criada! Envie seus dados para a nuvem quando quiser.');
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-3">
      <p className="text-xs text-zinc-500">Opcional. O app funciona sem conta; a nuvem serve para guardar uma cópia e usar em outro dispositivo.</p>
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-zinc-950 p-1" role="tablist">
        {(['login', 'register'] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={`rounded-md py-1.5 text-sm transition ${mode === m ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'}`}
          >
            {m === 'login' ? 'Entrar' : 'Criar conta'}
          </button>
        ))}
      </div>
      {mode === 'register' && (
        <Field label="Nome">
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} autoComplete="name" />
        </Field>
      )}
      <Field label="E-mail">
        <input type="email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
      </Field>
      <Field label={mode === 'register' ? 'Senha (mínimo 8 caracteres)' : 'Senha'}>
        <input
          type="password"
          className={inputCls}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          minLength={mode === 'register' ? 8 : undefined}
          autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
        />
      </Field>
      {showServer ? (
        <Field label="Endereço do servidor">
          <input className={inputCls} value={server} onChange={(e) => setServerInput(e.target.value)} placeholder="https://sua-api.onrender.com" />
        </Field>
      ) : (
        <button type="button" className="justify-self-start text-xs text-zinc-500 underline-offset-2 hover:underline" onClick={() => setShowServer(true)}>
          Servidor: {getServer()}
        </button>
      )}
      <button className={btnPrimary} disabled={!!busy}>
        {mode === 'login' ? 'Entrar' : 'Criar conta'}
      </button>
    </form>
  );
}

function LoggedIn({ user, busy, run, flash }: { user: { name: string; email: string }; busy: string | null; run: RunFn; flash: Flash }) {
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState('');
  const [, force] = useState(0);
  const last = syncState.lastSync;

  const upload = () =>
    run('Enviando', async () => {
      const snapshot = await buildSnapshot();
      try {
        const r = await api.upload(snapshot, syncState.version);
        syncState.save(r.serverVersion);
        flash(`Dados enviados: ${r.counts.incomes} renda(s) e ${r.counts.expenses} gasto(s).`);
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 409) throw e;
        const ok = await ask({
          title: 'Os dados na nuvem mudaram',
          message:
            'Outro dispositivo enviou alterações depois da sua última sincronização.\n\nSe continuar, os dados da nuvem serão SUBSTITUÍDOS pelos deste dispositivo. Para ficar com os da nuvem, cancele e use "Baixar da nuvem".',
          confirmText: 'Substituir os da nuvem',
          danger: true,
        });
        if (!ok) return flash('Envio cancelado. Nada foi alterado.', false);
        const r = await api.upload(snapshot, syncState.version, true);
        syncState.save(r.serverVersion);
        flash('Dados da nuvem substituídos pelos deste dispositivo.');
      }
      force((n) => n + 1);
    });

  const download = () =>
    run('Baixando', async () => {
      const ok = await ask({
        title: 'Baixar dados da nuvem?',
        message: 'Os dados DESTE dispositivo serão substituídos pelos da nuvem. Exporte um backup antes, se quiser guardar os atuais.',
        confirmText: 'Baixar e substituir',
        danger: true,
      });
      if (!ok) return;
      const remote = await api.download();
      await replaceAllData(remote);
      syncState.save(remote.serverVersion);
      flash(`Dados baixados: ${remote.data.incomes.length} renda(s) e ${remote.data.expenses.length} gasto(s).`);
      force((n) => n + 1);
    });

  const logout = () =>
    run('Saindo', async () => {
      await api.logout();
      flash('Você saiu da conta. Os dados deste dispositivo continuam aqui.');
    });

  function confirmDelete(e: FormEvent) {
    e.preventDefault();
    run('Excluindo conta', async () => {
      await api.deleteAccount(password);
      flash('Conta e dados da nuvem excluídos. Os dados deste dispositivo foram mantidos.');
    });
  }

  return (
    <div className="grid gap-3">
      <div>
        <p className="text-sm font-medium text-zinc-100">{user.name}</p>
        <p className="text-xs text-zinc-500">
          {user.email} · {last ? `última sincronização em ${fmtDateTime(last)}` : 'ainda não sincronizado'}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button className={btnPrimary} onClick={upload} disabled={!!busy}>Enviar para a nuvem</button>
        <button className={btnGhost} onClick={download} disabled={!!busy}>Baixar da nuvem</button>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className={btnGhost} onClick={logout} disabled={!!busy}>Sair</button>
        {!deleting && (
          <button className={btnDanger} onClick={() => setDeleting(true)} disabled={!!busy}>Excluir conta</button>
        )}
      </div>
      {deleting && (
        <form onSubmit={confirmDelete} className="grid gap-2 rounded-xl border border-red-900/60 bg-red-950/20 p-3">
          <p className="text-xs text-red-300">Apaga sua conta e TODOS os dados na nuvem. Os dados deste dispositivo não são afetados.</p>
          <input type="password" className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Confirme sua senha" autoComplete="current-password" required aria-label="Senha para excluir a conta" />
          <div className="flex gap-2">
            <button type="button" className={btnGhost} onClick={() => setDeleting(false)}>Cancelar</button>
            <button className={btnDanger} disabled={!!busy}>Excluir definitivamente</button>
          </div>
        </form>
      )}
    </div>
  );
}

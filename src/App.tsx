import { useEffect, useMemo, useRef, useState, type ReactNode, type FormEvent, type DragEvent } from 'react';
import {
  Activity,
  ArrowDownUp,
  ArrowRight,
  BarChart3,
  Check,
  ChevronRight,
  Copy,
  Download,
  GripVertical,
  History,
  LayoutDashboard,
  Lock,
  LockOpen,
  Menu,
  Minus,
  Plus,
  Search,
  Settings as SettingsIcon,
  Shield,
  Shuffle,
  Swords,
  HeartPulse,
  Trash2,
  Upload,
  Users,
  X,
  AlertTriangle,
  Undo2,
  CheckCircle2,
  FileJson,
  RotateCcw,
  UserPlus,
  Layers,
  Info,
  Sparkles,
} from 'lucide-react';
import {
  CLASSES,
  ROLES,
  ROLE_NAMES,
  asScore,
  eligible,
  isAvailable,
  playerMap,
  countTotal,
  teamRole,
  defaults,
  demoPlayers,
  newPlayer,
  reconcileComposition,
  type State,
  type Player,
  type Role,
  type ClassName,
  type Counts,
  type Composition,
  type Settings,
  type Team,
} from './model';
import { generateTeams, groupPlan, balanceMetrics, maxCompleteTeams, roleStats, movePlayer } from './balance';
import {
  loadState,
  saveState,
  validateState,
  mergeState,
  exportJSON,
  download,
  discordText,
  plainText,
  raidCSV,
  rescalePlayer,
} from './storage';

type Page = 'dashboard' | 'roster' | 'rankings' | 'raid' | 'settings' | 'transfer';
const roleIcon = { tank: Shield, healer: HeartPulse, dps: Swords };
const plural = { tank: 'Tanks', healer: 'Healers', dps: 'DPS' };
const nav = [
  { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
  { id: 'roster', label: 'Guild roster', icon: Users },
  { id: 'rankings', label: 'Player rankings', icon: BarChart3 },
  { id: 'raid', label: 'Raid builder', icon: Swords },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
  { id: 'transfer', label: 'Import / export', icon: FileJson },
] as const;
const classNames = Object.keys(CLASSES) as ClassName[];
const specSuggestions: Record<ClassName, string[]> = {
  Warrior: ['Arms', 'Fury', 'Protection'],
  Paladin: ['Holy', 'Protection', 'Retribution'],
  Hunter: ['Beast Mastery', 'Marksmanship', 'Survival'],
  Rogue: ['Assassination', 'Combat', 'Subtlety'],
  Priest: ['Discipline', 'Holy', 'Shadow'],
  Shaman: ['Elemental', 'Enhancement', 'Restoration'],
  Mage: ['Arcane', 'Fire', 'Frost'],
  Warlock: ['Affliction', 'Demonology', 'Destruction'],
  Druid: ['Balance', 'Feral Combat', 'Restoration'],
};
function RoleIcon({ role, size = 16 }: { role: Role; size?: number }) {
  const Icon = roleIcon[role];
  return <Icon size={size} className={'role-' + role} />;
}
function ClassLabel({ p, sub = false }: { p: Player; sub?: boolean }) {
  return (
    <span className="class-label">
      <span
        className="class-avatar"
        style={{
          color: CLASSES[p.class],
          background: CLASSES[p.class] + '16',
          borderColor: CLASSES[p.class] + '44',
        }}
      >
        {p.class.slice(0, 2).toUpperCase()}
      </span>
      <span>
        <strong style={{ color: CLASSES[p.class] }}>{p.name}</strong>
        {sub && <small>{p.class}</small>}
      </span>
    </span>
  );
}
function Dialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const dlg = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dlg.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dlg}
      className="modal"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dlg.current) onClose();
      }}
    >
      <div className="modal-inner">
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-button" aria-label="Close dialog" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
function Num({
  value,
  onChange,
  max = 100,
  min = 0,
  label,
  nullable = false,
}: {
  value: number | null;
  onChange: (v: number | null) => void | boolean;
  max?: number;
  min?: number;
  label: string;
  nullable?: boolean;
}) {
  const cancel = useRef(false);
  const [draft, setDraft] = useState(value === null ? '' : String(value));
  useEffect(() => setDraft(value === null ? '' : String(value)), [value]);
  return (
    <input
      aria-label={label}
      className="number-input"
      type="number"
      min={min}
      max={max}
      step={nullable ? 'any' : 1}
      placeholder={nullable ? '—' : undefined}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (cancel.current) {
          cancel.current = false;
          return;
        }
        if (draft.trim() === '' && nullable) {
          onChange(null);
          return;
        }
        const v = Number(draft);
        if (draft.trim() === '' || !Number.isFinite(v)) {
          setDraft(value === null ? '' : String(value));
          return;
        }
        const next = Math.max(min, Math.min(max, nullable ? v : Math.floor(v)));
        setDraft(onChange(next) === false ? String(value) : String(next));
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          cancel.current = true;
          setDraft(value === null ? '' : String(value));
          e.currentTarget.blur();
        }
      }}
    />
  );
}
function Metric({
  label,
  value,
  detail,
  icon: Icon,
  color = 'gold',
}: {
  label: string;
  value: ReactNode;
  detail: string;
  icon: typeof Users;
  color?: string;
}) {
  return (
    <div className="metric panel">
      <div className="metric-top">
        <span>{label}</span>
        <span className={'metric-icon ' + color}>
          <Icon size={18} />
        </span>
      </div>
      <div className="metric-value">{value}</div>
      <small>{detail}</small>
    </div>
  );
}
function Empty({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Users size={29} />
      </span>
      <h3>{title}</h3>
      <p>{description}</p>
      <div className="button-row justify-center">{children}</div>
    </div>
  );
}
function PlayerEditor({
  initial,
  max,
  existing,
  onSave,
  onClose,
}: {
  initial: Player;
  max: number;
  existing: Player[];
  onSave: (p: Player) => void;
  onClose: () => void;
}) {
  const [p, setP] = useState(initial),
    [error, setError] = useState('');
  const update = (v: Partial<Player>) => setP((old) => ({ ...old, ...v }));
  function submit(e: FormEvent) {
    e.preventDefault();
    const name = p.name.trim();
    if (!name || existing.some((x) => x.id !== p.id && x.name.toLowerCase() === name.toLowerCase()))
      return setError('Enter a unique character name.');
    if (existing.length >= 2000 && !existing.some((x) => x.id === p.id))
      return setError('Maximum 2,000 characters per roster.');
    onSave({ ...p, name });
  }
  return (
    <Dialog
      title={existing.some((x) => x.id === p.id) ? 'Edit character' : 'Add character'}
      onClose={onClose}
    >
      <form onSubmit={submit} className="form-stack">
        <label>
          Character name
          <input
            autoFocus
            required
            maxLength={80}
            value={p.name}
            onChange={(e) => update({ name: e.target.value })}
            placeholder="e.g. Sunwarden"
          />
        </label>
        <div className="form-grid">
          <label>
            Class
            <select value={p.class} onChange={(e) => update({ class: e.target.value as ClassName })}>
              {classNames.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Primary role
            <select
              value={p.primaryRole}
              onChange={(e) => {
                const r = e.target.value as Role;
                update({ primaryRole: r });
              }}
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_NAMES[r]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Secondary role
            <select
              value={p.secondaryRole ?? ''}
              onChange={(e) => update({ secondaryRole: (e.target.value || null) as Role | null })}
            >
              <option value="">None</option>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_NAMES[r]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="form-grid">
          <label>
            Primary specialization
            <input
              list="spec-options"
              maxLength={80}
              value={p.primarySpec ?? ''}
              placeholder="e.g. Protection"
              onChange={(e) => update({ primarySpec: e.target.value })}
            />
          </label>
          <label>
            Secondary specialization
            <input
              list="spec-options"
              maxLength={80}
              value={p.secondarySpec ?? ''}
              placeholder="Optional, e.g. Retribution"
              onChange={(e) => update({ secondarySpec: e.target.value })}
            />
          </label>
        </div>
        <datalist id="spec-options">
          {specSuggestions[p.class].map((spec) => (
            <option key={spec} value={spec} />
          ))}
        </datalist>
        <div className="form-grid three">
          {ROLES.map((r) => (
            <label key={r}>
              {ROLE_NAMES[r]} score
              <input
                type="number"
                min={0}
                max={max}
                step="any"
                placeholder="Unrated"
                value={p.scores[r] ?? ''}
                onChange={(e) =>
                  update({
                    scores: {
                      ...p.scores,
                      [r]: e.target.value === '' ? null : Math.max(0, Math.min(max, Number(e.target.value))),
                    },
                  })
                }
              />
            </label>
          ))}
        </div>
        <label>
          Notes
          <textarea
            maxLength={2000}
            rows={3}
            value={p.notes}
            onChange={(e) => update({ notes: e.target.value })}
            placeholder="Off-spec, raid leader, gear requirements…"
          />
        </label>
        <div className="check-row">
          <label>
            <input
              type="checkbox"
              checked={p.available}
              onChange={(e) => update({ available: e.target.checked })}
            />{' '}
            Available for raid
          </label>
          <label>
            <input
              type="checkbox"
              checked={p.active}
              onChange={(e) => update({ active: e.target.checked })}
            />{' '}
            Active member
          </label>
        </div>
        {error && <div className="alert">{error}</div>}
        <div className="button-row end">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" type="submit">
            <Check size={16} /> Save character
          </button>
        </div>
      </form>
    </Dialog>
  );
}
function BulkEditor({
  existing,
  onSave,
  onClose,
}: {
  existing: Player[];
  onSave: (players: Player[]) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(''),
    [error, setError] = useState('');
  function parse() {
    const used = new Set(existing.map((p) => p.name.toLowerCase()));
    const rows: Player[] = [];
    for (const [i, line] of value.split('\n').entries()) {
      if (!line.trim()) continue;
      const [name, c, r = 'dps', secondary = '', ...rest] = line.split(/[,\t]/).map((s) => s.trim());
      const cl = classNames.find((x) => x.toLowerCase() === c?.toLowerCase());
      const role = ROLES.find((x) => x === r.toLowerCase());
      const sr = ROLES.find((x) => x === secondary.toLowerCase());
      if (!name || name.length > 80 || !cl || !role || (secondary && !sr) || rest.length) {
        setError('Line ' + (i + 1) + ': expected name, class, primary role, optional secondary role.');
        return;
      }
      if (used.has(name.toLowerCase())) {
        setError('Duplicate character: ' + name);
        return;
      }
      used.add(name.toLowerCase());
      rows.push({ ...newPlayer(name, cl, role), secondaryRole: sr ?? null });
    }
    if (!rows.length) return setError('Enter at least one character.');
    if (rows.length + existing.length > 2000) return setError('Maximum 2,000 characters per roster.');
    onSave(rows);
  }
  return (
    <Dialog title="Bulk add players" onClose={onClose}>
      <div className="form-stack">
        <p className="muted">
          One player per line, separated by commas or tabs. Primary role defaults to DPS; scores start
          unrated.
        </p>
        <textarea
          autoFocus
          rows={9}
          className="mono"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={'Sunwarden, Paladin, Tank, DPS\nFrostbane, Mage, DPS\nMoonweave, Druid, Healer'}
        />
        {error && <div className="alert">{error}</div>}
        <div className="button-row end">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={parse}>
            <UserPlus size={16} /> Add players
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function Roster({
  state,
  ranking,
  updatePlayer,
  setPlayers,
  onAdd,
  onBulk,
  onDemo,
  onRaid,
}: {
  state: State;
  ranking: boolean;
  updatePlayer: (p: Player) => void;
  setPlayers: (p: Player[]) => void;
  onAdd: (p?: Player) => void;
  onBulk: () => void;
  onDemo: () => void;
  onRaid: () => void;
}) {
  const [q, setQ] = useState(''),
    [classFilter, setClassFilter] = useState('all'),
    [roleFilter, setRoleFilter] = useState('all'),
    [status, setStatus] = useState('all'),
    [rank, setRank] = useState<Role | 'overall'>('dps'),
    [sort, setSort] = useState<{ key: string; desc: boolean }>({
      key: ranking ? 'score' : 'name',
      desc: ranking,
    });
  const score = (p: Player) => p.scores[rank === 'overall' ? p.primaryRole : rank];
  const rankingPool = state.players.filter((p) => p.active && (rank === 'overall' || eligible(p, rank)));
  const rankOf = (p: Player) =>
    score(p) === null || !p.active
      ? '—'
      : String(1 + rankingPool.filter((x) => score(x) !== null && score(x)! > score(p)!).length).padStart(
          2,
          '0',
        );
  const result = state.players
    .filter(
      (p) =>
        (p.name + ' ' + p.notes).toLowerCase().includes(q.toLowerCase()) &&
        (classFilter === 'all' || p.class === classFilter) &&
        (roleFilter === 'all' || eligible(p, roleFilter as Role)) &&
        (status === 'all' ||
          (status === 'available'
            ? isAvailable(p)
            : status === 'active'
              ? p.active
              : status === 'inactive'
                ? !p.active
                : p.active && !p.available)) &&
        (!ranking || rank === 'overall' || eligible(p, rank)),
    )
    .sort((a, b) => {
      const val = (p: Player) =>
        sort.key === 'score'
          ? score(p)
          : ROLES.includes(sort.key as Role)
            ? p.scores[sort.key as Role]
            : sort.key === 'role'
              ? ROLE_NAMES[p.primaryRole]
              : sort.key === 'class'
                ? p.class
                : p.name;
      const x = val(a),
        y = val(b);
      if (x === null) return y === null ? 0 : 1;
      if (y === null) return -1;
      const d = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
      return sort.desc ? -d : d;
    });
  const toggleSort = (key: string) =>
    setSort((s) => ({
      key,
      desc: s.key === key ? !s.desc : key !== 'name' && key !== 'class' && key !== 'role',
    }));
  const sortHead = (key: string, label: string) => (
    <button className="sort-label" onClick={() => toggleSort(key)}>
      {label}
      <ArrowDownUp size={12} className={sort.key === key ? 'active-sort' : ''} />
    </button>
  );
  const selectAll = (available: boolean) =>
    setPlayers(
      state.players.map((p) => (result.some((x) => x.id === p.id) && p.active ? { ...p, available } : p)),
    );
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>{ranking ? 'Player rankings' : 'Guild roster'}</h1>
          <p>
            {ranking
              ? 'Compare role performance and update officer-assigned ratings.'
              : 'Manage your members, role assignments and raid availability.'}
          </p>
        </div>
        <div className="button-row">
          {!ranking && (
            <>
              <button className="btn" onClick={onBulk}>
                <Users size={16} /> Bulk add
              </button>
              <button className="btn primary" onClick={() => onAdd()}>
                <Plus size={18} /> Add player
              </button>
            </>
          )}
        </div>
      </div>
      {ranking && (
        <div className="tab-row">
          {(['dps', 'tank', 'healer', 'overall'] as const).map((r) => (
            <button
              key={r}
              onClick={() => {
                setRank(r);
                setSort({ key: 'score', desc: true });
              }}
              className={'tab ' + (rank === r ? 'selected' : '')}
            >
              {r === 'overall' ? <Activity size={16} /> : <RoleIcon role={r} />}{' '}
              {r === 'overall' ? 'Overall' : ROLE_NAMES[r]}
            </button>
          ))}
        </div>
      )}
      <section className="panel roster-panel">
        <div className="table-toolbar">
          <div className="search-box">
            <Search size={17} />
            <input
              aria-label="Search roster"
              placeholder="Search characters…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <select
            aria-label="Filter class"
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
          >
            <option value="all">All classes</option>
            {classNames.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <select aria-label="Filter role" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
            <option value="all">All roles</option>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_NAMES[r]}
              </option>
            ))}
          </select>
          <select aria-label="Filter availability" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">All statuses</option>
            <option value="available">Available</option>
            <option value="unavailable">Unavailable</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
          <span className="spacer" />
          {!ranking && (
            <button
              className="btn small"
              disabled={!result.some((p) => p.active)}
              onClick={() => {
                const clear = result.filter((p) => p.active).every((p) => p.available);
                if (
                  !clear ||
                  confirm('Clear availability for filtered active players and remove their raid assignments?')
                )
                  selectAll(!clear);
              }}
            >
              {result.filter((p) => p.active).every((p) => p.available)
                ? 'Clear availability'
                : 'Select available'}
            </button>
          )}
        </div>
        {state.players.length === 0 ? (
          <Empty
            title="Your roster is empty"
            description="Add your guild members or load the sample roster to explore the raid builder."
          >
            <button className="btn primary" onClick={() => onAdd()}>
              <Plus size={17} /> Add player
            </button>
            <button className="btn" onClick={onDemo}>
              Load fictional demo
            </button>
          </Empty>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  {ranking && <th>Rank</th>}
                  <th>{sortHead('name', 'Character')}</th>
                  <th>{sortHead('class', 'Class')}</th>
                  <th>{sortHead('role', 'Primary role')}</th>
                  {!ranking && <th>Secondary</th>}
                  {ranking ? (
                    <th>{sortHead('score', 'Score')}</th>
                  ) : (
                    ROLES.map((r) => <th key={r}>{sortHead(r, ROLE_NAMES[r] + ' score')}</th>)
                  )}
                  <th>Available</th>
                  <th>Status</th>
                  <th className="right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {result.map((p) => (
                  <tr key={p.id} className={!p.active ? 'inactive-row' : ''}>
                    {ranking && <td className="rank-number">{rankOf(p)}</td>}
                    <td>
                      <ClassLabel p={p} />
                      {p.notes && (
                        <small className="note-preview" title={p.notes}>
                          {p.notes}
                        </small>
                      )}
                    </td>
                    <td style={{ color: CLASSES[p.class] }}>{p.class}</td>
                    <td>
                      <span className="role-label">
                        <RoleIcon role={p.primaryRole} />
                        {ROLE_NAMES[p.primaryRole]}
                      </span>
                      {p.primarySpec && <small className="note-preview">{p.primarySpec}</small>}
                    </td>
                    {!ranking && (
                      <td className="muted">
                        {p.secondaryRole ? ROLE_NAMES[p.secondaryRole] : p.secondarySpec ? 'Same role' : '—'}
                        {p.secondarySpec && <small className="note-preview">{p.secondarySpec}</small>}
                      </td>
                    )}
                    {(ranking ? [rank === 'overall' ? p.primaryRole : rank] : ROLES).map((r) => (
                      <td key={r}>
                        <Num
                          label={p.name + ' ' + ROLE_NAMES[r] + ' score'}
                          max={state.settings.maxScore}
                          nullable
                          value={p.scores[r]}
                          onChange={(v) => updatePlayer({ ...p, scores: { ...p.scores, [r]: v } })}
                        />
                      </td>
                    ))}
                    <td>
                      <label className="switch">
                        <input
                          type="checkbox"
                          aria-label={p.name + ' available'}
                          checked={p.available && p.active}
                          disabled={!p.active}
                          onChange={(e) => updatePlayer({ ...p, available: e.target.checked })}
                        />
                        <span />
                      </label>
                    </td>
                    <td>
                      <button
                        className={'status-pill ' + (p.active ? 'active' : '')}
                        onClick={() => updatePlayer({ ...p, active: !p.active })}
                        title={'Toggle active status for ' + p.name}
                      >
                        <span />
                        {p.active ? 'Active' : 'Inactive'}
                      </button>
                    </td>
                    <td>
                      <div className="button-row end">
                        <button className="btn small" title={'Edit ' + p.name} onClick={() => onAdd(p)}>
                          Edit
                        </button>
                        <button
                          className="icon-button danger"
                          aria-label={'Delete ' + p.name}
                          onClick={() => {
                            if (confirm('Delete ' + p.name + ' from roster?'))
                              setPlayers(state.players.filter((x) => x.id !== p.id));
                          }}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {result.length === 0 && (
              <div className="empty compact">
                <p>No players match the filters.</p>
              </div>
            )}
          </div>
        )}
        <div className="table-foot">
          <span>
            Showing {result.length} of {state.players.length} characters · Scores: 0–{state.settings.maxScore}
          </span>
          <span>
            {state.players.filter(isAvailable).length} available{' '}
            <button className="text-button" onClick={onRaid}>
              Build raid <ArrowRight size={14} />
            </button>
          </span>
        </div>
      </section>
    </>
  );
}

function RecentRaids({ state }: { state: State }) {
  const raids = [
    state.composition,
    ...state.history.filter((c) => c.createdAt !== state.composition?.createdAt),
  ]
    .filter((c): c is Composition => !!c)
    .slice(0, 4);
  return (
    <section className="panel panel-pad">
      <h2>Recent compositions</h2>
      {!raids.length && <p className="muted">Generated teams will appear here.</p>}
      {raids.map((c, i) => (
        <div className="history-row" key={i}>
          <div>
            <strong>{c.teams.map((t) => t.name).join(' · ')}</strong>
            <small>
              {new Date(c.createdAt).toLocaleString()} · {c.mode}
            </small>
          </div>
          <span>{c.teams.reduce((total, t) => total + t.members.length, 0)} assigned</span>
        </div>
      ))}
    </section>
  );
}
function RaidHistory({ state, onRestore }: { state: State; onRestore: (c: Composition) => void }) {
  const map = playerMap(state.players);
  return (
    <div className="form-stack">
      {!state.history.length ? (
        <p className="muted">Generate a raid to save a snapshot.</p>
      ) : (
        state.history.map((c, i) => (
          <details key={i}>
            <summary>
              {new Date(c.createdAt).toLocaleString()} · {c.teams.length} teams · {c.mode}
            </summary>
            {c.teams.map((t) => (
              <section key={t.id} className="history-team">
                <h3>{t.name}</h3>
                {ROLES.map((r) => (
                  <p key={r}>
                    <strong>{plural[r]} · </strong>
                    {teamRole(t, r)
                      .map((a) => {
                        const p = map.get(a.playerId);
                        return !p
                          ? 'Removed player'
                          : p.name + (isAvailable(p) && eligible(p, r) ? '' : ' (ineligible)');
                      })
                      .join(', ') || '—'}
                  </p>
                ))}
              </section>
            ))}
            <button
              className="btn"
              onClick={() => {
                if (
                  confirm('Restore these teams? Removed, unavailable or ineligible players will be omitted.')
                )
                  onRestore(c);
              }}
            >
              Restore
            </button>
          </details>
        ))
      )}
    </div>
  );
}
function Dashboard({
  state,
  onNavigate,
  onDemo,
  onAdd,
}: {
  state: State;
  onNavigate: (p: Page) => void;
  onDemo: () => void;
  onAdd: () => void;
}) {
  const { players, settings, composition } = state,
    available = players.filter(isAvailable),
    active = players.filter((p) => p.active),
    unrated = active.filter((p) => p.scores[p.primaryRole] === null).length;
  const roleCount = Object.fromEntries(
    ROLES.map((r) => [r, available.filter((p) => p.primaryRole === r).length]),
  ) as Counts;
  const complete = useMemo(
    () => settings.templates.map((t) => ({ size: t.size, count: maxCompleteTeams(players, t.counts) })),
    [players, settings.templates],
  );
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Overview</h1>
          <p>Prepare your roster. Build stronger, fairer raid teams.</p>
        </div>
        <div className="button-row">
          <button className="btn" onClick={onAdd}>
            <UserPlus size={16} /> Add player
          </button>
          <button className="btn primary" onClick={() => onNavigate('raid')}>
            <Swords size={17} /> Build raid <ChevronRight size={16} />
          </button>
        </div>
      </div>
      <div className="hero panel">
        <div className="hero-copy">
          <h2>{players.length ? 'Your next raid starts here.' : 'Assemble your guild.'}</h2>
          <p>
            {players.length
              ? 'Manage availability, refine performance scores and create balanced raid compositions in minutes.'
              : 'Import your private Body Count JSON backup or start with a fictional demo roster.'}
          </p>
          <div className="button-row">
            <button className="btn primary" onClick={() => onNavigate(players.length ? 'raid' : 'transfer')}>
              {players.length ? 'Open raid builder' : 'Import Body Count JSON'} <ArrowRight size={16} />
            </button>
            {!players.length && (
              <button className="btn" onClick={onDemo}>
                Load fictional demo
              </button>
            )}
          </div>
        </div>
        <div className="hero-mark" aria-hidden="true">
          <div className="crest-ring">
            <Shield size={132} strokeWidth={0.6} />
            <Swords size={90} strokeWidth={1} />
          </div>
        </div>
      </div>
      <div className="metrics">
        <Metric
          label="Registered members"
          value={players.length}
          detail={active.length + ' active · ' + (players.length - active.length) + ' inactive'}
          icon={Users}
        />
        <Metric
          label="Raid ready"
          value={available.length}
          detail={
            players.length
              ? Math.round((available.length / players.length) * 100) + '% of roster'
              : 'Set player availability'
          }
          icon={CheckCircle2}
          color="green"
        />
        <Metric
          label="Unrated players"
          value={unrated}
          detail="Missing primary-role score"
          icon={Activity}
          color="blue"
        />
        <Metric
          label="Generated raids"
          value={composition?.teams.length ?? 0}
          detail={composition ? 'Current composition' : 'No composition yet'}
          icon={Layers}
          color="purple"
        />
      </div>
      <div className="dash-grid">
        <section className="panel panel-pad">
          <div className="section-head">
            <div>
              <h2>Role coverage</h2>
              <p>Available members by primary role</p>
            </div>
            <button className="text-button" onClick={() => onNavigate('roster')}>
              Roster <ChevronRight size={14} />
            </button>
          </div>
          {ROLES.map((r) => (
            <div className="coverage" key={r}>
              <span className={'role-bubble role-' + r}>
                <RoleIcon role={r} size={19} />
              </span>
              <div className="coverage-main">
                <div className="row-between">
                  <strong>{plural[r]}</strong>
                  <span>
                    {roleCount[r]} <small className="muted">primary</small>
                  </span>
                </div>
                <div className="progress">
                  <div
                    className={'bar-' + r}
                    style={{ width: (available.length ? (roleCount[r] / available.length) * 100 : 0) + '%' }}
                  />
                </div>
                <small>
                  {available.filter((p) => p.primaryRole !== r && p.secondaryRole === r).length} off-spec
                  eligible
                </small>
              </div>
            </div>
          ))}
        </section>
        <section className="panel panel-pad">
          <div className="section-head">
            <div>
              <h2>Raid readiness</h2>
              <p>Complete teams possible with role matching</p>
            </div>
            <Swords size={19} className="muted" />
          </div>
          {complete.map((t) => (
            <div className="readiness-row" key={t.size}>
              <div className="raid-size-icon">{t.size}</div>
              <div>
                <strong>{t.size}-player raid</strong>
                <small>
                  {settings.templates.find((x) => x.size === t.size)?.counts.tank} tank ·{' '}
                  {settings.templates.find((x) => x.size === t.size)?.counts.healer} heal ·{' '}
                  {settings.templates.find((x) => x.size === t.size)?.counts.dps} DPS
                </small>
              </div>
              <span className={'readiness-count ' + (t.count ? 'green-text' : 'muted')}>
                {t.count} <small>teams</small>
              </span>
            </div>
          ))}
          <button className="btn full" onClick={() => onNavigate('raid')}>
            Configure raids <ArrowRight size={15} />
          </button>
        </section>
      </div>
      <section className="panel panel-pad">
        <div className="section-head">
          <div>
            <h2>Class distribution</h2>
            <p>Active guild members</p>
          </div>
          <span className="muted">{active.length} total</span>
        </div>
        <div className="class-grid">
          {classNames.map((c) => {
            const count = active.filter((p) => p.class === c).length;
            return (
              <div className="class-summary" key={c}>
                <span className="class-dot" style={{ background: CLASSES[c] }} />
                <span style={{ color: CLASSES[c] }}>{c}</span>
                <strong>{count}</strong>
              </div>
            );
          })}
        </div>
      </section>
      <RecentRaids state={state} />
    </>
  );
}
type RaidSize = 10 | 20 | 40 | 'custom' | 'full';

function RaidBuilder({
  state,
  onComposition,
  onGenerate,
  onSettings,
  onNavigate,
  onUndo,
  canUndo,
  notify,
}: {
  state: State;
  onComposition: (c: Composition | null) => void;
  onGenerate: (c: Composition) => void;
  onSettings: (s: Settings) => void;
  onNavigate: (p: Page) => void;
  onUndo: () => void;
  canUndo: boolean;
  notify: (s: string) => void;
}) {
  const { players, settings, composition } = state;
  const [size, setSize] = useState<RaidSize>(() => {
      if (!composition) return 10;
      const counts = composition.teams[0].target;
      return (
        ([10, 20, 40] as const).find((n) =>
          settings.templates.some((t) => t.size === n && ROLES.every((r) => t.counts[r] === counts[r])),
        ) ?? 'custom'
      );
    }),
    [custom, setCustom] = useState<Counts>(composition?.teams[0].target ?? { tank: 2, healer: 2, dps: 6 }),
    [groupCounts, setGroupCounts] = useState<Partial<Record<RaidSize, string>>>(() =>
      composition ? { [size]: String(composition.teams.length) } : {},
    ),
    [busy, setBusy] = useState(false),
    [warnings, setWarnings] = useState<string[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [showHistory, setShowHistory] = useState(false),
    [copyOpen, setCopyOpen] = useState(false);
  const map = useMemo(() => playerMap(players), [players]),
    available = useMemo(() => players.filter(isAvailable), [players]);
  const fullCounts = useMemo(() => {
    const c: Counts = { tank: 0, healer: 0, dps: 0 };
    const locks = new Map(
      composition?.teams.flatMap((t) =>
        t.members.filter((a) => a.locked).map((a) => [a.playerId, a.role] as const),
      ),
    );
    for (const p of available) c[locks.get(p.id) ?? p.primaryRole]++;
    return c;
  }, [available, composition]);
  const template =
    size === 'full'
      ? fullCounts
      : size === 'custom'
        ? custom
        : settings.templates.find((t) => t.size === size)!.counts;
  const raidSize = countTotal(template);
  const requested = size === 'full' ? '1' : groupCounts[size];
  const { count: teamCount, max, auto, valid, slots } = groupPlan(raidSize, available.length, requested);
  const canGenerate = !busy && available.length > 0 && raidSize > 0 && raidSize <= 500 && valid;
  function setGroupCount(value?: string) {
    setGroupCounts((counts) => ({ ...counts, [size]: value }));
    setWarnings([]);
  }
  const assigned = new Set(composition?.teams.flatMap((t) => t.members.map((a) => a.playerId)) ?? []);
  const bench = available.filter((p) => !assigned.has(p.id));
  const metrics = composition ? balanceMetrics(composition.teams, players, settings.maxScore) : null;
  const unratedAssigned =
    composition?.teams.reduce(
      (n, t) => n + t.members.filter((a) => map.get(a.playerId)?.scores[a.role] === null).length,
      0,
    ) ?? 0;
  const liveWarnings = composition
    ? composition.teams.flatMap((t) => [
        ...ROLES.filter((r) => teamRole(t, r).length < t.target[r]).map(
          (r) =>
            t.name +
            ' is missing ' +
            (t.target[r] - teamRole(t, r).length) +
            ' ' +
            ROLE_NAMES[r] +
            ' slot(s).',
        ),
        ...classNames
          .filter(
            (c) =>
              (settings.classMinimums[c] ?? 0) >
              t.members.filter((a) => map.get(a.playerId)?.class === c).length,
          )
          .map((c) => t.name + ' is below the ' + c + ' minimum.'),
      ])
    : [];
  const reportWarnings = [
    ...warnings.filter((w) => w.startsWith('No alternative') || w.startsWith('Generation')),
    ...liveWarnings,
    ...(composition && bench.length ? [bench.length + ' available on the bench.'] : []),
  ];
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (pending.current) clearTimeout(pending.current);
    },
    [],
  );
  const generate = (mode: 'optimize' | 'shuffle') => {
    setBusy(true);
    setWarnings([]);
    setSelected(null);
    pending.current = setTimeout(() => {
      try {
        const result = generateTeams(players, settings, {
          counts: template,
          teamCount,
          mode,
          previous: composition,
          history: state.history,
        });
        if (result.composition) {
          onGenerate(result.composition);
          setWarnings(result.warnings);
          notify(mode === 'optimize' ? 'Optimized raid teams generated.' : 'Balanced shuffle completed.');
        } else {
          setWarnings(['Generation blocked: ' + result.error]);
          notify(result.error ?? 'Unable to generate teams.');
        }
      } catch (e) {
        setWarnings(['Generation failed: ' + (e as Error).message]);
      } finally {
        setBusy(false);
      }
    }, 30);
  };
  const move = (id: string, teamId: string | null, role?: Role, swapId?: string) => {
    if (!composition) return;
    const next = movePlayer(composition, players, id, teamId, role, swapId);
    if (next.error) notify(next.error);
    else {
      onComposition(next.composition);
      setWarnings([]);
    }
    setSelected(null);
  };
  const drop = (e: DragEvent, teamId: string | null, role?: Role, swapId?: string) => {
    e.preventDefault();
    e.stopPropagation();
    const id = e.dataTransfer.getData('text/plain');
    if (id) move(id, teamId, role, swapId);
  };
  const startDrag = (e: DragEvent, id: string) => {
    e.dataTransfer.setData('text/plain', id);
    e.dataTransfer.effectAllowed = 'move';
  };
  const copy = async () => {
    if (!composition) return;
    try {
      await navigator.clipboard.writeText(discordText(composition, players, settings.hideScores));
      notify('Discord composition copied.');
    } catch {
      setCopyOpen(true);
    }
  };
  function lock(t: Team, id: string) {
    if (!composition) return;
    onComposition({
      ...composition,
      teams: composition.teams.map((x) =>
        x.id === t.id
          ? { ...x, members: x.members.map((a) => (a.playerId === id ? { ...a, locked: !a.locked } : a)) }
          : x,
      ),
    });
  }
  const selectionText = selected ? map.get(selected)?.name : null;
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Raid builder</h1>
          <p>Optimization is heuristic. Review roles and ratings before sharing.</p>
        </div>
        <div className="button-row">
          <button className="btn" onClick={() => setShowHistory(true)}>
            <History size={16} /> History
          </button>
          <button className="btn" onClick={() => onNavigate('roster')}>
            <Users size={16} /> {available.length} available
          </button>
        </div>
      </div>
      <section className="panel panel-pad builder-config">
        <div className="section-head">
          <div>
            <h2>Configure composition</h2>
            <p>Choose a raid size and group count. Role slots are per group.</p>
          </div>
          <button className="text-button" onClick={() => onNavigate('settings')}>
            <SettingsIcon size={15} /> Balancing settings
          </button>
        </div>
        <div className="size-options">
          {([10, 20, 40, 'custom', 'full'] as const).map((n) => (
            <button
              key={n}
              className={'size-option ' + (size === n ? 'selected' : '')}
              aria-pressed={size === n}
              onClick={() => {
                setSize(n);
                setWarnings([]);
              }}
            >
              <span>
                {typeof n === 'number' ? (
                  n
                ) : n === 'custom' ? (
                  <SettingsIcon size={22} />
                ) : (
                  <Users size={22} />
                )}
              </span>
              <small>
                {typeof n === 'number' ? 'PLAYER RAID' : n === 'custom' ? 'CUSTOM' : 'FULL ROSTER'}
              </small>
            </button>
          ))}
        </div>
        {size !== 'full' && (
          <div className="group-picker">
            <div>
              <label htmlFor="raid-groups">
                <Layers size={17} /> Raid groups
              </label>
              <small id="group-summary" aria-live="polite">
                {!valid ? (
                  <span className="warning-text">Enter a whole number from 1 to {max}.</span>
                ) : (
                  <>
                    {teamCount} × {raidSize} players · {slots} slots
                  </>
                )}
              </small>
            </div>
            <div className="group-controls">
              <button
                className="btn"
                aria-pressed={requested === undefined}
                title="Use the number of groups that fit the available headcount"
                onClick={() => setGroupCount()}
              >
                Auto ({auto})
              </button>
              <div className="group-stepper">
                <button
                  aria-label="Remove one group"
                  disabled={!valid || teamCount <= 1}
                  onClick={() => setGroupCount(String(teamCount - 1))}
                >
                  <Minus size={18} />
                </button>
                <input
                  id="raid-groups"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={max}
                  value={requested ?? auto}
                  aria-invalid={!valid}
                  aria-describedby="group-summary"
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => setGroupCount(e.target.value)}
                />
                <button
                  aria-label="Add one group"
                  disabled={!valid || teamCount >= max}
                  onClick={() => setGroupCount(String(teamCount + 1))}
                >
                  <Plus size={18} />
                </button>
              </div>
            </div>
          </div>
        )}
        <div className="config-grid" role="group" aria-label="Roles per group">
          {ROLES.map((r) => (
            <label className="config-role" key={r}>
              <RoleIcon role={r} size={18} />
              <span>{plural[r]}</span>
              {size === 'custom' ? (
                <Num
                  label={plural[r] + ' per raid'}
                  value={custom[r]}
                  max={500}
                  onChange={(v) => setCustom((c) => ({ ...c, [r]: Math.floor(v ?? 0) }))}
                />
              ) : (
                <strong>{template[r]}</strong>
              )}
            </label>
          ))}
        </div>
        <div className="builder-bottom">
          <div className="muted">
            <strong className="plain-text">{available.length} available</strong>
            {raidSize < 1 || raidSize > 500 ? (
              <span className="warning-text"> · Choose 1–500 players per group.</span>
            ) : (
              valid && (
                <>
                  {slots > available.length && (
                    <span className="warning-text"> · {slots - available.length} short</span>
                  )}
                  {slots < available.length && <> · At least {available.length - slots} on bench</>}
                  {slots === available.length && <> · {slots} slots</>}
                </>
              )
            )}
          </div>
          <div className="button-row">
            <button disabled={!canGenerate} className="btn" onClick={() => generate('shuffle')}>
              <Shuffle size={17} /> Balanced shuffle
            </button>
            <button disabled={!canGenerate} className="btn primary" onClick={() => generate('optimize')}>
              {busy ? <RotateCcw size={17} className="spin" /> : <Sparkles size={17} />}{' '}
              {busy ? 'Optimizing…' : 'Optimize teams'}
            </button>
          </div>
        </div>
      </section>
      {reportWarnings.length > 0 && (
        <div className="alert warning" role="alert">
          <AlertTriangle size={18} />
          <div>
            {reportWarnings.map((w, i) => (
              <div key={i}>{w}</div>
            ))}
          </div>
        </div>
      )}
      {!composition ? (
        <section className="panel">
          <Empty
            title="No raid teams generated"
            description="The balancer will distribute players based on eligible roles, scores and class composition."
          >
            <button className="btn primary" disabled={!canGenerate} onClick={() => generate('optimize')}>
              <Sparkles size={16} /> Generate first composition
            </button>
            {!available.length && (
              <button className="btn" onClick={() => onNavigate('roster')}>
                Manage roster
              </button>
            )}
          </Empty>
        </section>
      ) : (
        <>
          <section className="panel panel-pad balance-banner">
            <div className="balance-value">
              <div
                className="balance-ring"
                style={{
                  background: 'conic-gradient(var(--green) ' + metrics!.rating * 3.6 + 'deg, var(--line) 0)',
                }}
              >
                <span>
                  {metrics!.rating.toFixed(0)}
                  <small>%</small>
                </span>
              </div>
              <div>
                <h2>
                  {metrics!.fill < 1
                    ? 'Incomplete composition'
                    : unratedAssigned
                      ? 'Provisional balance'
                      : metrics!.rating >= 90
                        ? 'Excellent balance'
                        : metrics!.rating >= 75
                          ? 'Good balance'
                          : 'Needs attention'}
                </h2>
                <p>
                  {composition.teams.length} {composition.teams.length === 1 ? 'group' : 'groups'} ·{' '}
                  {assigned.size} assigned · {bench.length} benched
                  {unratedAssigned > 0 ? ' · ' + unratedAssigned + ' unrated assignments' : ''}
                </p>
                <small title="Rating = (100 − largest normalized role-average gap) × fraction of filled slots. Unrated scores use midpoint.">
                  Balance measures role gaps and filled slots, not strength. <Info size={13} />
                </small>
              </div>
            </div>
            <div className="gap-list">
              {ROLES.map((r) => (
                <div key={r}>
                  <RoleIcon role={r} />
                  <span>{ROLE_NAMES[r]} gap</span>
                  <strong>{metrics!.gaps[r].toFixed(1)}</strong>
                </div>
              ))}
            </div>
          </section>
          <div className="results-heading">
            <div>
              <h2>Raid compositions</h2>
              <p>Drag players or select a player and click a destination. Locked players stay in place.</p>
            </div>
            <div className="button-row">
              <button
                className="btn"
                disabled={!canUndo}
                onClick={() => {
                  setWarnings([]);
                  setSelected(null);
                  onUndo();
                }}
              >
                <Undo2 size={16} /> Undo
              </button>
              <button
                className="btn"
                onClick={() => {
                  if (confirm('Clear raid composition and all locks?')) {
                    onComposition(null);
                    setWarnings([]);
                    setSelected(null);
                  }
                }}
              >
                <Trash2 size={15} /> Clear
              </button>
              <button className="btn primary" onClick={copy}>
                <Copy size={16} /> Copy for Discord
              </button>
            </div>
          </div>
          {selectionText && (
            <div className="selection-strip" role="status">
              <GripVertical size={17} /> Selected: <strong>{selectionText}</strong> — choose a vacant slot,
              another player, or the bench.
              <button className="icon-button" aria-label="Cancel selection" onClick={() => setSelected(null)}>
                <X size={16} />
              </button>
            </div>
          )}
          <div className="raid-grid">
            {composition.teams.map((t) => {
              const stats = ROLES.map((r) => roleStats(t, map, settings.maxScore, r));
              const ratings = t.members
                .map((a) => map.get(a.playerId)!.scores[a.role])
                .filter((v): v is number => v !== null);
              const avg = ratings.length
                ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1)
                : '—';
              return (
                <article className="panel team-card" key={t.id}>
                  <div className="team-head">
                    <div className="team-emblem">
                      <Swords size={21} />
                    </div>
                    <div className="team-title">
                      <input
                        aria-label={'Rename ' + t.name}
                        value={t.name}
                        maxLength={80}
                        onChange={(e) =>
                          onComposition({
                            ...composition,
                            teams: composition.teams.map((x) =>
                              x.id === t.id ? { ...x, name: e.target.value } : x,
                            ),
                          })
                        }
                      />
                      <small>
                        {t.members.length}/{countTotal(t.target)} members · rated avg {avg}
                      </small>
                    </div>
                    <span
                      className={'status-pill ' + (t.members.length === countTotal(t.target) ? 'active' : '')}
                    >
                      <span />
                      {t.members.length === countTotal(t.target) ? 'Ready' : 'Incomplete'}
                    </span>
                  </div>
                  <div className="team-stats">
                    {ROLES.map((r, i) => (
                      <div key={r}>
                        <span>
                          <RoleIcon role={r} />
                          {ROLE_NAMES[r]}
                        </span>
                        <strong>{stats[i].avg?.toFixed(1) ?? '—'}</strong>
                        {stats[i].unrated > 0 && <small>{stats[i].unrated} unrated*</small>}
                      </div>
                    ))}
                  </div>
                  {ROLES.map((r) => (
                    <div
                      className="team-role"
                      key={r}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => drop(e, t.id, r)}
                    >
                      <div className="team-role-title">
                        <RoleIcon role={r} />
                        <strong>{plural[r]}</strong>
                        <span>
                          {teamRole(t, r).length}/{t.target[r]}
                        </span>
                      </div>
                      {teamRole(t, r)
                        .sort(
                          (a, b) =>
                            asScore(map.get(b.playerId)!, r, settings.maxScore) -
                            asScore(map.get(a.playerId)!, r, settings.maxScore),
                        )
                        .map((a) => {
                          const p = map.get(a.playerId)!;
                          return (
                            <div
                              key={a.playerId}
                              className={'raid-player ' + (selected === p.id ? 'selected-player' : '')}
                              draggable={!a.locked}
                              onDragStart={(e) => startDrag(e, p.id)}
                              onDragOver={(e) => e.preventDefault()}
                              onDrop={(e) => drop(e, t.id, r, p.id)}
                            >
                              <button
                                className="raid-player-main"
                                aria-pressed={selected === p.id}
                                onClick={() =>
                                  selected && selected !== p.id
                                    ? move(selected, t.id, r, p.id)
                                    : setSelected(a.locked ? null : selected === p.id ? null : p.id)
                                }
                                title={a.locked ? 'Locked player' : 'Select to move or swap'}
                              >
                                <GripVertical size={15} className="muted" />
                                <ClassLabel p={p} />
                                {p.primaryRole !== r && <span className="offspec">OFF</span>}
                                <span className="spacer" />
                                <strong className="score-chip">{p.scores[r] ?? 'Unrated'}</strong>
                              </button>
                              <button
                                className={'icon-button ' + (a.locked ? 'locked' : '')}
                                title={a.locked ? 'Unlock player' : 'Lock to team and role'}
                                aria-label={(a.locked ? 'Unlock ' : 'Lock ') + p.name}
                                onClick={() => {
                                  setSelected(null);
                                  lock(t, p.id);
                                }}
                              >
                                {a.locked ? <Lock size={15} /> : <LockOpen size={15} />}
                              </button>
                            </div>
                          );
                        })}
                      {Array.from({ length: Math.max(0, t.target[r] - teamRole(t, r).length) }, (_, i) => (
                        <button
                          key={i}
                          className="vacant"
                          onClick={() => selected && move(selected, t.id, r)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => drop(e, t.id, r)}
                        >
                          <Plus size={14} /> Unfilled {ROLE_NAMES[r]} slot
                        </button>
                      ))}
                    </div>
                  ))}
                  <div className="team-classes">
                    {classNames.map((c) => {
                      const count = t.members.filter((a) => map.get(a.playerId)?.class === c).length;
                      return count > 0 ? (
                        <span key={c} title={c} style={{ color: CLASSES[c], borderColor: CLASSES[c] + '44' }}>
                          {c} {count}
                        </span>
                      ) : null;
                    })}
                  </div>
                </article>
              );
            })}
          </div>
          <section
            className="panel panel-pad bench"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => drop(e, null)}
          >
            <div className="section-head">
              <div>
                <h2>
                  Bench & unassigned <span className="muted">({bench.length})</span>
                </h2>
                <p>Available players not assigned to a raid.</p>
              </div>
              {selected && assigned.has(selected) && (
                <button className="btn" onClick={() => move(selected, null)}>
                  Move to bench
                </button>
              )}
            </div>
            {bench.length ? (
              <div className="bench-grid">
                {bench.map((p) => (
                  <button
                    key={p.id}
                    className={'bench-player ' + (selected === p.id ? 'selected-player' : '')}
                    draggable
                    onDragStart={(e) => startDrag(e, p.id)}
                    onClick={() => setSelected(selected === p.id ? null : p.id)}
                  >
                    <ClassLabel p={p} />
                    <RoleIcon role={p.primaryRole} />
                  </button>
                ))}
              </div>
            ) : (
              <p className="muted">All available players are assigned. Drop a player here to bench them.</p>
            )}
          </section>
          <div className="export-bar">
            <span className="muted">
              * Averages include rated players only. Gaps and balance use {settings.maxScore / 2} for unrated
              slots.
            </span>
            <div className="button-row">
              <label className="inline-check">
                <input
                  type="checkbox"
                  checked={settings.hideScores}
                  onChange={(e) => onSettings({ ...settings, hideScores: e.target.checked })}
                />{' '}
                Hide scores in export
              </label>
              <button
                className="btn"
                onClick={() =>
                  download('raid-teams.txt', plainText(composition, players, settings.hideScores))
                }
              >
                <Download size={15} /> Text
              </button>
              <button
                className="btn"
                onClick={() =>
                  download('raid-teams.csv', raidCSV(composition, players, settings.hideScores), 'text/csv')
                }
              >
                <Download size={15} /> CSV
              </button>
            </div>
          </div>
        </>
      )}
      {showHistory && (
        <Dialog title="Previous compositions" onClose={() => setShowHistory(false)}>
          <RaidHistory
            state={state}
            onRestore={(c) => {
              onComposition(reconcileComposition(c, players));
              setShowHistory(false);
              setSelected(null);
              setWarnings([]);
              setSize('custom');
              setCustom(c.teams[0].target);
              setGroupCounts((counts) => ({ ...counts, custom: String(c.teams.length) }));
            }}
          />
        </Dialog>
      )}
      {copyOpen && composition && (
        <Dialog title="Copy composition" onClose={() => setCopyOpen(false)}>
          <p className="muted">Clipboard access was unavailable. Select and copy the text below.</p>
          <textarea
            readOnly
            rows={12}
            value={discordText(composition, players, settings.hideScores)}
            onFocus={(e) => e.target.select()}
          />
        </Dialog>
      )}
    </>
  );
}
function SettingsPage({
  state,
  onSettings,
  onRescale,
}: {
  state: State;
  onSettings: (s: Settings) => void;
  onRescale: (max: number) => void;
}) {
  const s = state.settings,
    update = (x: Partial<Settings>) => onSettings({ ...s, ...x });
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Settings</h1>
          <p>Customize scoring, team templates and balancing priorities.</p>
        </div>
      </div>
      <div className="settings-grid">
        <section className="panel panel-pad form-stack">
          <div className="section-head">
            <div>
              <h2>Guild & scoring</h2>
              <p>Changes are saved automatically.</p>
            </div>
            <SettingsIcon size={19} className="muted" />
          </div>
          <label>
            Guild name
            <input
              maxLength={80}
              value={s.guildName}
              onChange={(e) => update({ guildName: e.target.value })}
            />
          </label>
          <label>
            Maximum performance score{' '}
            <Num
              label="Maximum score"
              value={s.maxScore}
              min={1}
              max={10000}
              onChange={(v) => {
                const n = Math.round(v ?? 100);
                if (n === s.maxScore || !confirm('Rescale all existing scores proportionally to ' + n + '?'))
                  return false;
                onRescale(n);
              }}
            />
          </label>
          <p className="muted">
            Unrated is different from zero. Balancing uses the midpoint of the configured score scale for
            unrated players, without changing their stored ratings.
          </p>
          <label className="inline-check">
            <input
              type="checkbox"
              checked={s.hideScores}
              onChange={(e) => update({ hideScores: e.target.checked })}
            />{' '}
            Hide scores in Discord and exported raid reports
          </label>
        </section>
        <section className="panel panel-pad form-stack">
          <div className="section-head">
            <div>
              <h2>Balancing priorities</h2>
              <p>Higher weights emphasize that objective.</p>
            </div>
            <Activity size={19} className="muted" />
          </div>
          {(['tank', 'healer', 'dps', 'diversity'] as const).map((r) => (
            <label className="slider-label" key={r}>
              <div className="row-between">
                <span>{r === 'diversity' ? 'Class diversity' : ROLE_NAMES[r] + ' balance'}</span>
                <strong>{s.weights[r]}%</strong>
              </div>
              <input
                aria-label={r + ' weight'}
                type="range"
                min={0}
                max={100}
                value={s.weights[r]}
                onChange={(e) => update({ weights: { ...s.weights, [r]: Number(e.target.value) } })}
              />
            </label>
          ))}
          <button className="btn small" onClick={() => update({ weights: defaults().weights })}>
            Reset priorities
          </button>
        </section>
        <section className="panel panel-pad form-stack">
          <div className="section-head">
            <div>
              <h2>Raid templates</h2>
              <p>Edit the role mix for each standard raid size.</p>
            </div>
            <Swords size={19} className="muted" />
          </div>
          {s.templates.map((t) => (
            <TemplateEditor
              key={t.size}
              template={t}
              onSave={(counts) =>
                update({ templates: s.templates.map((x) => (x.size === t.size ? { ...x, counts } : x)) })
              }
            />
          ))}
        </section>
        <section className="panel panel-pad form-stack">
          <div className="section-head">
            <div>
              <h2>Balanced shuffle</h2>
              <p>Rotate players without sacrificing balance.</p>
            </div>
            <Shuffle size={19} className="muted" />
          </div>
          <label className="slider-label">
            <div className="row-between">
              <span>Minimum balance rating</span>
              <strong>{s.shuffleThreshold}%</strong>
            </div>
            <input
              aria-label="Minimum balance rating"
              type="range"
              min={0}
              max={100}
              value={s.shuffleThreshold}
              onChange={(e) => update({ shuffleThreshold: Number(e.target.value) })}
            />
          </label>
          <label className="inline-check">
            <input
              type="checkbox"
              checked={s.avoidRepeats}
              onChange={(e) => update({ avoidRepeats: e.target.checked })}
            />{' '}
            Minimize repeated pairings from the most recent raid
          </label>
          <p className="muted">
            If no alternative meets the threshold, the best feasible result is shown with a warning.
          </p>
        </section>
        <section className="panel panel-pad form-stack wide">
          <div className="section-head">
            <div>
              <h2>Class minimums per team</h2>
              <p>
                Soft targets for required buffs and utility. Unmet targets are reported, not silently ignored.
              </p>
            </div>
            <Users size={19} className="muted" />
          </div>
          <div className="class-grid">
            {classNames.map((c) => (
              <label key={c} className="class-min">
                <span className="class-dot" style={{ background: CLASSES[c] }} />
                <span style={{ color: CLASSES[c] }}>{c}</span>
                <Num
                  label={c + ' minimum'}
                  value={s.classMinimums[c] ?? 0}
                  max={500}
                  onChange={(v) => update({ classMinimums: { ...s.classMinimums, [c]: Math.floor(v ?? 0) } })}
                />
              </label>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
function TemplateEditor({
  template,
  onSave,
}: {
  template: { size: number; counts: Counts };
  onSave: (c: Counts) => void;
}) {
  const [draft, setDraft] = useState(template.counts);
  useEffect(() => setDraft(template.counts), [template.counts]);
  const total = countTotal(draft),
    changed = ROLES.some((r) => draft[r] !== template.counts[r]);
  return (
    <div className="template-edit">
      <div className="row-between">
        <strong>{template.size}-player raid</strong>
        <small className={total !== template.size ? 'warning-text' : 'muted'}>
          {total}/{template.size} slots
        </small>
      </div>
      <div className="form-grid three">
        {ROLES.map((r) => (
          <label key={r}>
            {plural[r]}
            <Num
              value={draft[r]}
              label={template.size + ' raid ' + r}
              max={template.size}
              onChange={(v) => setDraft((d) => ({ ...d, [r]: Math.floor(v ?? 0) }))}
            />
          </label>
        ))}
      </div>
      <button
        className="btn small"
        disabled={!changed || total !== template.size}
        onClick={() => onSave(draft)}
      >
        Save template
      </button>
    </div>
  );
}
function Transfer({
  state,
  onImport,
  notify,
}: {
  state: State;
  onImport: (s: State) => void;
  notify: (s: string) => void;
}) {
  const [incoming, setIncoming] = useState<State | null>(null),
    [fileName, setFileName] = useState(''),
    [mode, setMode] = useState<'replace' | 'merge'>('replace'),
    [error, setError] = useState(''),
    [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null),
    readId = useRef(0);
  const read = async (file?: File) => {
    if (!file) return;
    const id = ++readId.current;
    setError('');
    setIncoming(null);
    setFileName(file.name);
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('Backup exceeds 10 MB.');
      const data = validateState(JSON.parse(await file.text()));
      if (id === readId.current) setIncoming(data);
    } catch (e) {
      if (id === readId.current) setError((e as Error).message);
    }
  };
  const preview = useMemo(() => {
    if (!incoming) return null;
    try {
      return { state: mode === 'replace' ? incoming : mergeState(state, incoming) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [mode, incoming, state]);
  const matches =
    incoming?.players.filter((p) =>
      state.players.some((x) => x.id === p.id || x.name.toLowerCase() === p.name.toLowerCase()),
    ).length ?? 0;
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Import / export</h1>
          <p>Back up your guild data or transfer it between officers.</p>
        </div>
      </div>
      <div className="settings-grid">
        <section className="panel panel-pad form-stack">
          <div className="section-head">
            <div>
              <h2>Export backup</h2>
              <p>Download your entire workspace as versioned JSON.</p>
            </div>
            <Download size={20} className="muted" />
          </div>
          <div className="backup-preview">
            <FileJson size={35} />
            <div>
              <strong>raid-forge-roster.json</strong>
              <small>
                {state.players.length} players · {state.history.length} historical compositions · schema v1
              </small>
            </div>
          </div>
          <button
            className="btn primary full"
            onClick={() => {
              exportJSON(state);
              notify('Roster backup downloaded.');
            }}
          >
            <Download size={17} /> Export JSON
          </button>
          <p className="muted">
            Includes player names, specs, private scores, availability, settings and raid history. Share only
            with trusted officers.
          </p>
        </section>
        <section className="panel panel-pad form-stack">
          <div className="section-head">
            <div>
              <h2>Import backup</h2>
              <p>Preview and validate before replacing or merging.</p>
            </div>
            <Upload size={20} className="muted" />
          </div>
          <input
            type="file"
            aria-label="Roster backup"
            ref={input}
            accept=".json,.txt,application/json"
            className="hidden"
            onChange={(e) => {
              void read(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button
            className={'dropzone ' + (drag ? 'dragging' : '')}
            onClick={() => input.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              void read(e.dataTransfer.files[0]);
            }}
          >
            <Upload size={30} />
            <strong>Choose a JSON backup</strong>
            <small>or drag and drop it here</small>
          </button>
          {fileName && <small className="muted">{fileName}</small>}
          {error && (
            <div className="alert">
              <AlertTriangle size={16} />
              {error}
            </div>
          )}
          {incoming && (
            <>
              <div className="alert success">
                <CheckCircle2 size={18} /> Valid backup: {incoming.players.length} players, {matches} matching
                your roster.
              </div>
              <div className="form-stack">
                <label className="inline-check">
                  <input
                    type="radio"
                    name="importmode"
                    checked={mode === 'replace'}
                    onChange={() => setMode('replace')}
                  />{' '}
                  Replace: restore all incoming roster, settings and history.
                </label>
                <label className="inline-check">
                  <input
                    type="radio"
                    name="importmode"
                    checked={mode === 'merge'}
                    onChange={() => setMode('merge')}
                  />{' '}
                  Merge: update matches and add new players; preserve local settings/history and clear current
                  teams.
                </label>
              </div>
              {preview?.error && (
                <div role="alert" className="alert">
                  {preview.error}
                </div>
              )}
              <button
                className="btn primary"
                disabled={!preview?.state}
                onClick={() => {
                  if (
                    preview?.state &&
                    confirm(
                      mode === 'replace'
                        ? 'Replace your entire local workspace with ' +
                            incoming.players.length +
                            ' imported players? Export a backup first if needed.'
                        : 'Merge ' +
                            incoming.players.length +
                            ' players into the roster and clear current teams?',
                    )
                  ) {
                    onImport(preview.state);
                    setIncoming(null);
                    setFileName('');
                    notify('Import complete.');
                  }
                }}
              >
                <Check size={16} /> Confirm {mode}
              </button>
            </>
          )}
        </section>
      </div>
      <div className="panel panel-pad privacy-note">
        <Shield size={25} />
        <div>
          <h2>Local data only</h2>
          <p>
            Your roster and scores remain in this browser. No accounts, tracking, uploads or server storage
            are used. Export a backup before clearing browser data or moving to another device.
          </p>
        </div>
      </div>
    </>
  );
}
export default function App() {
  const [loaded] = useState(loadState),
    [state, setState] = useState<State>(loaded.state),
    [page, setPage] = useState<Page>('dashboard'),
    [editing, setEditing] = useState<Player | null>(null),
    [bulk, setBulk] = useState(false),
    [toast, setToast] = useState(''),
    [saveError, setSaveError] = useState(loaded.error ?? ''),
    [mobileOpen, setMobileOpen] = useState(false),
    [undo, setUndo] = useState<(Composition | null)[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function notify(s: string) {
    setToast(s);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(''), 4200);
  }
  useEffect(() => {
    if (loaded.error && state === loaded.state) return;
    try {
      saveState(state);
      setSaveError('');
    } catch (e) {
      setSaveError('Local saving failed. Export a backup before leaving this page.');
    }
  }, [state, loaded]);
  const navigate = (p: Page) => {
    setPage(p);
    setMobileOpen(false);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };
  function setPlayers(players: Player[]) {
    setState((s) => ({ ...s, players, composition: reconcileComposition(s.composition, players) }));
    setUndo([]);
  }
  const changePlayer = (p: Player) =>
    setState((s) => {
      const players = s.players.some((x) => x.id === p.id)
        ? s.players.map((x) => (x.id === p.id ? p : x))
        : [...s.players, p];
      const composition = reconcileComposition(s.composition, players);
      return { ...s, players, composition };
    });
  function savePlayer(p: Player) {
    changePlayer(p);
    setEditing(null);
    setUndo([]);
    notify(p.name + ' saved.');
  }
  function demo() {
    if (state.players.length && !confirm('Add a demonstration roster to existing players?')) return;
    const existing = new Set(state.players.map((p) => p.name.toLowerCase()));
    const p = demoPlayers(state.settings.maxScore).filter((x) => !existing.has(x.name.toLowerCase()));
    setPlayers([...state.players, ...p]);
    notify('Demo roster loaded: ' + p.length + ' players.');
    navigate('roster');
  }
  function changeComp(c: Composition | null) {
    setUndo((u) => [state.composition, ...u].slice(0, 30));
    setState((s) => ({ ...s, composition: c }));
  }
  function generated(c: Composition) {
    setUndo([]);
    setState((s) => {
      const prior = s.composition;
      // Keep the last officer edits when archiving an existing raid.
      const history = prior
        ? [prior, ...s.history.filter((h) => h.createdAt !== prior.createdAt)]
        : s.history;
      return { ...s, composition: c, history: [c, ...history].slice(0, 20) };
    });
  }
  const setSettings = (settings: Settings) => setState((s) => ({ ...s, settings }));
  const saveLabel = saveError ? 'Save issue' : 'Saved locally';
  return (
    <div className="shell">
      <aside className={'sidebar ' + (mobileOpen ? 'mobile-open' : '')}>
        <div className="brand">
          <div className="brand-icon">
            <Swords size={24} />
          </div>
          <div>
            <div className="brand-name">
              RAID<span>FORGE</span>
            </div>
            <small>WoW Forever</small>
          </div>
          <button
            className="mobile-close icon-button"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
          >
            <X size={20} />
          </button>
        </div>
        <div className="guild-switch">
          <div className="guild-icon">
            <Shield size={20} />
          </div>
          <div>
            <strong>{state.settings.guildName || 'My guild'}</strong>
            <small>Guild workspace</small>
          </div>
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav>
          {nav.map((n) => (
            <button
              key={n.id}
              className={'nav-button ' + (page === n.id ? 'active' : '')}
              aria-current={page === n.id ? 'page' : undefined}
              onClick={() => navigate(n.id)}
            >
              <n.icon size={19} />
              <span>{n.label}</span>
              {n.id === 'roster' && <span className="nav-count">{state.players.length}</span>}
              {page === n.id && <span className="active-mark" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="local-status">
            <span className={saveError ? 'dot warning-dot' : 'dot'} />
            <div>
              <strong>{saveLabel}</strong>
              <small>No server connection needed</small>
            </div>
          </div>
          <button
            className="btn full"
            onClick={() => {
              exportJSON(state);
              notify('Backup downloaded.');
            }}
          >
            <Download size={16} /> Export roster
          </button>
          <div className="sidebar-footer">
            Raid Forge <span>v1.0</span>
          </div>
        </div>
      </aside>
      {mobileOpen && (
        <button
          className="mobile-overlay"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <main className="main">
        <header className="topbar">
          <button
            className="mobile-menu icon-button"
            aria-label="Open navigation"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen(true)}
          >
            <Menu size={22} />
          </button>
          <div className="breadcrumbs">
            <span>Workspace</span>
            <ChevronRight size={15} />
            <strong>{nav.find((n) => n.id === page)?.label}</strong>
          </div>
          <div className="top-right">
            <span className="local-indicator">
              <span className="dot" /> Local workspace
            </span>
            <button
              className="icon-button"
              title="Quick settings"
              aria-label="Quick settings"
              onClick={() => navigate('settings')}
            >
              <SettingsIcon size={19} />
            </button>
          </div>
        </header>
        <div className="content">
          {saveError && (
            <div className="alert warning" role="alert">
              <AlertTriangle size={18} />
              {saveError}
            </div>
          )}
          {page === 'dashboard' && (
            <Dashboard
              state={state}
              onNavigate={navigate}
              onDemo={demo}
              onAdd={() => setEditing(newPlayer())}
            />
          )}
          {(page === 'roster' || page === 'rankings') && (
            <Roster
              key={page}
              state={state}
              ranking={page === 'rankings'}
              updatePlayer={(p) => {
                changePlayer(p);
                setUndo([]);
              }}
              setPlayers={setPlayers}
              onAdd={(p) => setEditing(p ?? newPlayer())}
              onBulk={() => setBulk(true)}
              onDemo={demo}
              onRaid={() => navigate('raid')}
            />
          )}
          {page === 'raid' && (
            <RaidBuilder
              state={state}
              onComposition={changeComp}
              onGenerate={generated}
              onSettings={setSettings}
              onNavigate={navigate}
              onUndo={() => {
                if (undo.length) {
                  setState((s) => ({ ...s, composition: reconcileComposition(undo[0], s.players) }));
                  setUndo((u) => u.slice(1));
                }
              }}
              canUndo={undo.length > 0}
              notify={notify}
            />
          )}
          {page === 'settings' && (
            <SettingsPage
              state={state}
              onSettings={setSettings}
              onRescale={(max) =>
                setState((s) => ({
                  ...s,
                  settings: { ...s.settings, maxScore: max },
                  players: s.players.map((p) => rescalePlayer(p, s.settings.maxScore, max)),
                }))
              }
            />
          )}
          {page === 'transfer' && (
            <Transfer
              state={state}
              notify={notify}
              onImport={(s) => {
                setState(s);
                setUndo([]);
                navigate('roster');
              }}
            />
          )}
        </div>
      </main>
      {editing && (
        <PlayerEditor
          initial={editing}
          max={state.settings.maxScore}
          existing={state.players}
          onSave={savePlayer}
          onClose={() => setEditing(null)}
        />
      )}
      {bulk && (
        <BulkEditor
          existing={state.players}
          onSave={(p) => {
            setPlayers([...state.players, ...p]);
            setBulk(false);
            notify(p.length + ' players added.');
          }}
          onClose={() => setBulk(false)}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          <Info size={19} />
          {toast}
          <button className="icon-button" aria-label="Dismiss message" onClick={() => setToast('')}>
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

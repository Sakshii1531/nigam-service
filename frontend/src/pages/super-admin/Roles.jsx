import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  LockKeyhole,
  Plus,
  Search,
  Shield,
  Trash2,
  UserPlus,
  Users,
  X,
  AlertTriangle,
} from 'lucide-react';
import Sidebar from '../../components/super-admin/Sidebar';
import Topbar from '../../components/super-admin/Topbar';
import { apiRequest } from '../../lib/apiClient';

function extractKeys(role) {
  return (role?.permissions || []).map((p) => (typeof p === 'string' ? p : p.key)).filter(Boolean);
}

function sectionKeys(section) {
  return (section?.pages || []).flatMap((p) =>
    p.manageLabel ? [`${p.key}:view`, `${p.key}:manage`] : [`${p.key}:view`],
  );
}

const Roles = () => {
  const [tab, setTab] = useState('roles'); // 'roles' | 'staff'
  const [catalog, setCatalog] = useState([]);
  const [roles, setRoles] = useState([]);
  const [staff, setStaff] = useState([]);
  const [selectedRoleId, setSelectedRoleId] = useState(null);
  const [draftKeys, setDraftKeys] = useState(new Set());
  const [showAsm, setShowAsm] = useState(false);
  const [permSearch, setPermSearch] = useState('');
  const [staffSearch, setStaffSearch] = useState('');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');

  // Modals
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [newRoleName, setNewRoleName] = useState('');
  const [showStaffModal, setShowStaffModal] = useState(false);
  const [staffForm, setStaffForm] = useState({ name: '', email: '', phone: '', password: '', roleId: '' });
  const [resetFor, setResetFor] = useState(null); // staff user
  const [resetPassword, setResetPassword] = useState('');

  const notify = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3200);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [catData, roleData, staffData] = await Promise.all([
        apiRequest('/super-admin/roles/permission-catalog', { auth: true }),
        apiRequest('/super-admin/roles', { auth: true }),
        apiRequest('/super-admin/staff', { auth: true }),
      ]);
      const cat = Array.isArray(catData) ? catData : [];
      const rList = Array.isArray(roleData) ? roleData : [];
      const sList = Array.isArray(staffData) ? staffData : [];
      setCatalog(cat);
      setRoles(rList);
      setStaff(sList);
      setError('');

      const isSystemSuperAdmin = (r) => String(r.name || '').trim().toLowerCase() === 'super admin';
      const nonAsm = rList.filter((r) => !r.isAsmRole && !isSystemSuperAdmin(r));
      const preferred =
        rList.find((r) => r.id === selectedRoleId && !isSystemSuperAdmin(r)) || nonAsm[0] || null;
      if (preferred) {
        setSelectedRoleId(preferred.id);
        setDraftKeys(new Set(extractKeys(preferred)));
      }
    } catch (err) {
      setError(err.message || 'Could not load roles and permissions.');
    } finally {
      setLoading(false);
    }
  }, [selectedRoleId]);

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const allCatalogKeys = useMemo(
    () => new Set(catalog.flatMap((s) => sectionKeys(s))),
    [catalog],
  );

  const isSystemSuperAdmin = (r) => String(r?.name || '').trim().toLowerCase() === 'super admin';

  const visibleRoles = useMemo(
    () => roles.filter((r) => !isSystemSuperAdmin(r) && (showAsm || !r.isAsmRole)),
    [roles, showAsm],
  );

  const nonAsmRoles = useMemo(
    () => roles.filter((r) => !r.isAsmRole && !isSystemSuperAdmin(r)),
    [roles],
  );

  const selectedRole = useMemo(
    () => roles.find((r) => r.id === selectedRoleId) || null,
    [roles, selectedRoleId],
  );

  const selectRole = (role) => {
    setSelectedRoleId(role.id);
    setDraftKeys(new Set(extractKeys(role)));
    setError('');
  };

  const toggleView = (pageKey) => {
    setDraftKeys((prev) => {
      const next = new Set(prev);
      const v = `${pageKey}:view`;
      const m = `${pageKey}:manage`;
      if (next.has(v)) {
        next.delete(v);
        next.delete(m);
      } else {
        next.add(v);
      }
      return next;
    });
  };

  const toggleManage = (pageKey) => {
    setDraftKeys((prev) => {
      const next = new Set(prev);
      const v = `${pageKey}:view`;
      const m = `${pageKey}:manage`;
      if (next.has(m)) {
        next.delete(m);
      } else {
        next.add(v);
        next.add(m);
      }
      return next;
    });
  };

  const toggleSection = (section) => {
    const keys = sectionKeys(section);
    setDraftKeys((prev) => {
      const next = new Set(prev);
      const allOn = keys.every((k) => next.has(k));
      keys.forEach((k) => (allOn ? next.delete(k) : next.add(k)));
      return next;
    });
  };

  const handleSaveRole = async () => {
    if (!selectedRole) return;
    setSaving(true);
    setError('');
    try {
      const updated = await apiRequest(`/super-admin/roles/${selectedRole.id}`, {
        method: 'PUT',
        auth: true,
        body: { permissionKeys: Array.from(draftKeys) },
      });
      setRoles((prev) =>
        prev.map((r) =>
          r.id === selectedRole.id
            ? { ...r, ...updated, assignedCount: r.assignedCount, isAsmRole: r.isAsmRole }
            : r,
        ),
      );
      setDraftKeys(new Set(extractKeys(updated)));
      notify(`Saved permissions for "${selectedRole.name}".`);
    } catch (err) {
      setError(err.message || 'Could not save permissions.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateRole = async (e) => {
    e.preventDefault();
    const name = newRoleName.trim();
    if (!name) return;
    setSaving(true);
    setError('');
    try {
      const created = await apiRequest('/super-admin/roles', {
        method: 'POST',
        auth: true,
        body: { name, permissionKeys: ['requests:view'] },
      });
      const shaped = { ...created, assignedCount: 0, isAsmRole: false };
      setRoles((prev) => [shaped, ...prev]);
      setSelectedRoleId(shaped.id);
      setDraftKeys(new Set(extractKeys(shaped)));
      setNewRoleName('');
      setShowRoleModal(false);
      notify(`Role "${name}" created.`);
    } catch (err) {
      setError(err.message || 'Could not create role.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRole = async (role) => {
    if (!window.confirm(`Delete role "${role.name}"?`)) return;
    setError('');
    try {
      await apiRequest(`/super-admin/roles/${role.id}`, { method: 'DELETE', auth: true });
      const next = roles.filter((r) => r.id !== role.id);
      setRoles(next);
      if (selectedRoleId === role.id) {
        const fallback = next.find((r) => !r.isAsmRole) || next[0] || null;
        setSelectedRoleId(fallback?.id || null);
        setDraftKeys(new Set(fallback ? extractKeys(fallback) : []));
      }
      notify(`Deleted role "${role.name}".`);
    } catch (err) {
      setError(err.message || 'Could not delete role.');
    }
  };

  const handleCreateStaff = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const created = await apiRequest('/super-admin/staff', {
        method: 'POST',
        auth: true,
        body: {
          name: staffForm.name.trim(),
          email: staffForm.email.trim(),
          phone: staffForm.phone.trim() || undefined,
          password: staffForm.password,
          roleId: staffForm.roleId,
        },
      });
      setStaff((prev) => [created, ...prev]);
      setRoles((prev) =>
        prev.map((r) =>
          r.id === created.role?.id ? { ...r, assignedCount: (r.assignedCount || 0) + 1 } : r,
        ),
      );
      setStaffForm({ name: '', email: '', phone: '', password: '', roleId: nonAsmRoles[0]?.id || '' });
      setShowStaffModal(false);
      notify(`Added staff member "${created.name}".`);
    } catch (err) {
      setError(err.message || 'Could not create staff user.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateStaff = async (staffId, updates, msg) => {
    setError('');
    try {
      const updated = await apiRequest(`/super-admin/staff/${staffId}`, {
        method: 'PATCH',
        auth: true,
        body: updates,
      });
      setStaff((prev) => prev.map((s) => (s.id === staffId ? updated : s)));
      if (updates.roleId !== undefined) {
        const roleData = await apiRequest('/super-admin/roles', { auth: true });
        if (Array.isArray(roleData)) setRoles(roleData);
      }
      notify(msg);
    } catch (err) {
      setError(err.message || 'Could not update staff member.');
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (!resetFor || resetPassword.length < 6) return;
    setSaving(true);
    setError('');
    try {
      await apiRequest(`/super-admin/staff/${resetFor.id}/reset-password`, {
        method: 'POST',
        auth: true,
        body: { password: resetPassword },
      });
      setResetFor(null);
      setResetPassword('');
      notify('One-time password reset. User must change it on next login.');
    } catch (err) {
      setError(err.message || 'Could not reset password.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteStaff = async (member) => {
    if (!window.confirm(`Remove staff member "${member.name}"?`)) return;
    setError('');
    try {
      await apiRequest(`/super-admin/staff/${member.id}`, { method: 'DELETE', auth: true });
      setStaff((prev) => prev.filter((s) => s.id !== member.id));
      setRoles((prev) =>
        prev.map((r) =>
          r.id === member.role?.id ? { ...r, assignedCount: Math.max(0, (r.assignedCount || 1) - 1) } : r,
        ),
      );
      notify(`Removed "${member.name}".`);
    } catch (err) {
      setError(err.message || 'Could not remove staff user.');
    }
  };

  const activeCatalogOnCount = useMemo(
    () => Array.from(draftKeys).filter((k) => allCatalogKeys.has(k)).length,
    [draftKeys, allCatalogKeys],
  );

  const filteredCatalog = useMemo(() => {
    const q = permSearch.trim().toLowerCase();
    return catalog
      .map((s) => ({
        ...s,
        filteredPages: !q
          ? s.pages
          : s.pages.filter((p) => p.label.toLowerCase().includes(q) || s.title.toLowerCase().includes(q)),
      }))
      .filter((s) => s.filteredPages.length > 0);
  }, [catalog, permSearch]);

  const filteredStaff = useMemo(() => {
    const q = staffSearch.trim().toLowerCase();
    if (!q) return staff;
    return staff.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        (s.role?.name || '').toLowerCase().includes(q),
    );
  }, [staff, staffSearch]);

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex text-slate-800">
      <Sidebar />
      <div className="flex-1 lg:ml-64 min-h-screen flex flex-col min-w-0">
        <Topbar
          title="Roles & Staff Access"
          subtitle="Create platform roles, tick exact sidebar permissions, and assign roles to internal staff users"
        />

        <main className="p-4 lg:p-6 space-y-5 flex-1">
          {/* Header Row: Tabs + Primary Action */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
              <button
                type="button"
                onClick={() => setTab('roles')}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  tab === 'roles' ? 'bg-[#0D47A1] text-white' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Shield size={14} /> Roles &amp; Permissions
              </button>
              <button
                type="button"
                onClick={() => setTab('staff')}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  tab === 'staff' ? 'bg-[#0D47A1] text-white' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Users size={14} /> Staff Users
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${tab === 'staff' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>
                  {staff.length}
                </span>
              </button>
            </div>

            {tab === 'roles' ? (
              <button
                type="button"
                onClick={() => { setError(''); setShowRoleModal(true); }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0D47A1] hover:bg-[#0A3F91] text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                <Plus size={15} /> Create New Role
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setStaffForm({ name: '', email: '', phone: '', password: '', roleId: nonAsmRoles[0]?.id || '' });
                  setShowStaffModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0D47A1] hover:bg-[#0A3F91] text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                <UserPlus size={15} /> Add Staff Member
              </button>
            )}
          </div>

          {error && (
            <div className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-3 text-xs font-bold text-rose-700 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2"><AlertTriangle size={14} /> {error}</span>
              <button type="button" onClick={() => setError('')} className="underline cursor-pointer">Dismiss</button>
            </div>
          )}

          {loading ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-xs font-semibold text-slate-400">
              Loading roles and staff access…
            </div>
          ) : tab === 'roles' ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left Sticky Roles Rail */}
              <div className="lg:col-span-4 xl:col-span-3 bg-white rounded-2xl border border-slate-200 p-4 space-y-3 lg:sticky lg:top-20 shadow-xs">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-extrabold text-slate-900">Available Roles</h2>
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={showAsm}
                      onChange={(e) => setShowAsm(e.target.checked)}
                      className="accent-[#0D47A1]"
                    />
                    Show ASM
                  </label>
                </div>

                <div className="space-y-2 max-h-[68vh] overflow-y-auto pr-0.5">
                  {visibleRoles.length === 0 ? (
                    <p className="text-xs text-slate-400 py-6 text-center">No roles yet. Create one to start.</p>
                  ) : visibleRoles.map((role) => {
                    const active = role.id === selectedRoleId;
                    const count = extractKeys(role).length;
                    return (
                      <div
                        key={role.id}
                        onClick={() => selectRole(role)}
                        className={`p-3 rounded-xl border cursor-pointer transition-colors ${
                          active
                            ? 'border-[#0D47A1] bg-blue-50/60'
                            : 'border-slate-200/80 bg-slate-50/50 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-800 truncate">
                            <LockKeyhole size={13} className={active ? 'text-[#0D47A1]' : 'text-slate-400'} />
                            <span className="truncate">{role.name}</span>
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border border-slate-200 bg-white text-slate-500 shrink-0">
                            {role.isAsmRole ? 'ASM' : `${role.assignedCount || 0}`}
                          </span>
                        </div>
                        <div className="flex items-center justify-between mt-1">
                          <span className="text-[11px] text-slate-500">{count} permission{count === 1 ? '' : 's'}</span>
                          {!role.isAsmRole && (role.assignedCount || 0) === 0 && (
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); handleDeleteRole(role); }}
                              className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                              title="Delete role"
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Right 2-Column Sidebar-Matched Card Grid */}
              <div className="lg:col-span-8 xl:col-span-9 bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-xs">
                {!selectedRole ? (
                  <p className="text-sm text-slate-400 py-12 text-center">Select a role on the left to manage its permissions.</p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-base font-extrabold text-slate-900">{selectedRole.name}</h2>
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                            {selectedRole.isAsmRole
                              ? 'Zone-scoped ASM'
                              : `${selectedRole.assignedCount || 0} assigned user${selectedRole.assignedCount === 1 ? '' : 's'}`}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Tick exact sidebar links this role can View or Manage.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative">
                          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                          <input
                            type="text"
                            value={permSearch}
                            onChange={(e) => setPermSearch(e.target.value)}
                            placeholder="Search page..."
                            className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs outline-none focus:border-[#0D47A1] w-36"
                          />
                        </div>
                        <span className="text-xs font-bold text-slate-500 tabular-nums">
                          {activeCatalogOnCount} / {allCatalogKeys.size} ON
                        </span>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={handleSaveRole}
                          className="px-4 py-2 rounded-xl bg-[#0D47A1] hover:bg-[#0A3F91] disabled:opacity-60 text-white text-xs font-bold cursor-pointer shadow-xs"
                        >
                          {saving ? 'Saving…' : 'Save Changes'}
                        </button>
                      </div>
                    </div>

                    {selectedRole.isAsmRole && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
                        <strong>Auto-generated ASM Role:</strong> Managed from <code>/super-admin/asm</code>. Its zone-specific keys are preserved automatically on save.
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
                      {filteredCatalog.map((section) => {
                        const sKeys = sectionKeys(section);
                        const allOn = sKeys.length > 0 && sKeys.every((k) => draftKeys.has(k));
                        return (
                          <div key={section.id} className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-2.5">
                            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/70">
                              <span className="text-xs font-extrabold text-slate-800">{section.title}</span>
                              <button
                                type="button"
                                onClick={() => toggleSection(section)}
                                className={`text-[11px] font-bold px-2 py-0.5 rounded-md cursor-pointer shrink-0 transition-colors ${
                                  allOn
                                    ? 'bg-[#0D47A1] text-white'
                                    : 'border border-slate-200 bg-white text-slate-500 hover:text-slate-800'
                                }`}
                              >
                                {allOn ? 'All ON' : 'Select All'}
                              </button>
                            </div>
                            <div className="space-y-2">
                              {section.filteredPages.map((p) => {
                                const m = draftKeys.has(`${p.key}:manage`);
                                const v = m || draftKeys.has(`${p.key}:view`);
                                return (
                                  <div key={p.key} className="flex items-center justify-between gap-2 text-xs">
                                    <span className={`truncate ${v ? 'text-slate-900 font-semibold' : 'text-slate-500'}`}>
                                      {p.label}
                                    </span>
                                    <div className="flex items-center gap-2.5 shrink-0">
                                      <label className="flex items-center gap-1 cursor-pointer select-none">
                                        <input
                                          type="checkbox"
                                          checked={v}
                                          onChange={() => toggleView(p.key)}
                                          className="accent-[#0D47A1] w-3.5 h-3.5 cursor-pointer"
                                        />
                                        <span className={v ? 'text-slate-800' : 'text-slate-400'}>View</span>
                                      </label>
                                      {p.manageLabel ? (
                                        <label className="flex items-center gap-1 cursor-pointer select-none min-w-[74px]">
                                          <input
                                            type="checkbox"
                                            checked={m}
                                            onChange={() => toggleManage(p.key)}
                                            className="accent-[#0D47A1] w-3.5 h-3.5 cursor-pointer"
                                          />
                                          <span className={m ? 'text-slate-800 font-medium' : 'text-slate-400'}>
                                            {p.manageLabel}
                                          </span>
                                        </label>
                                      ) : (
                                        <span className="min-w-[74px] text-right text-slate-300">—</span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </div>
          ) : (
            /* TAB 2: STAFF USERS */
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
              <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900">Internal Staff &amp; Sub-Admin Users</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Each user logs in to the Super Admin panel and sees only the exact sidebar links ticked for their assigned role.
                  </p>
                </div>
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    value={staffSearch}
                    onChange={(e) => setStaffSearch(e.target.value)}
                    placeholder="Search name, email or role…"
                    className="pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-[#0D47A1] min-w-[220px]"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs min-w-[720px]">
                  <thead className="bg-slate-50 text-slate-500 uppercase border-b border-slate-100 text-[10.5px]">
                    <tr>
                      <th className="px-4 py-3 font-black">Staff Member</th>
                      <th className="px-4 py-3 font-black">Phone</th>
                      <th className="px-4 py-3 font-black">Assigned Role</th>
                      <th className="px-4 py-3 font-black">Status</th>
                      <th className="px-4 py-3 font-black text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredStaff.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-12 text-center text-slate-400 font-semibold">
                          No staff users yet. Click <strong>+ Add Staff Member</strong> to create one.
                        </td>
                      </tr>
                    ) : filteredStaff.map((member) => (
                      <tr key={member.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <p className="font-bold text-slate-900">{member.name}</p>
                          <p className="text-slate-500">{member.email}</p>
                        </td>
                        <td className="px-4 py-3 text-slate-600">{member.phone || '—'}</td>
                        <td className="px-4 py-3">
                          <select
                            value={member.role?.id || ''}
                            onChange={(e) =>
                              handleUpdateStaff(member.id, { roleId: e.target.value }, `Role updated for ${member.name}.`)
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold outline-none cursor-pointer"
                          >
                            {nonAsmRoles.map((r) => (
                              <option key={r.id} value={r.id}>{r.name}</option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                              member.status === 'Active'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-rose-50 text-rose-700 border border-rose-200'
                            }`}
                          >
                            {member.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => { setResetFor(member); setResetPassword(''); }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                              title="Reset password"
                            >
                              <KeyRound size={12} /> Reset
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateStaff(
                                  member.id,
                                  { status: member.status === 'Active' ? 'Suspended' : 'Active' },
                                  `${member.name} marked ${member.status === 'Active' ? 'Suspended' : 'Active'}.`,
                                )
                              }
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              {member.status === 'Active' ? 'Suspend' : 'Activate'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteStaff(member)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Delete staff user"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-6 right-6 z-50 bg-emerald-600 text-white px-4 py-2.5 rounded-xl shadow-lg text-xs font-bold flex items-center gap-2">
          <CheckCircle2 size={15} /> {toast}
        </div>
      )}

      {/* Create Role Modal */}
      {showRoleModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" onClick={() => setShowRoleModal(false)}>
          <form
            onSubmit={handleCreateRole}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">Create New Role</h3>
              <button type="button" onClick={() => setShowRoleModal(false)} className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <label className="block space-y-1 text-xs">
              <span className="font-bold text-slate-700">Role Name *</span>
              <input
                required
                autoFocus
                value={newRoleName}
                onChange={(e) => setNewRoleName(e.target.value)}
                placeholder="e.g. Inventory Manager"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none focus:border-[#0D47A1]"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowRoleModal(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-[#0D47A1] hover:bg-[#0A3F91] text-white text-xs font-bold disabled:opacity-60 cursor-pointer">
                {saving ? 'Creating…' : 'Create Role'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Staff Modal */}
      {showStaffModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" onClick={() => setShowStaffModal(false)}>
          <form
            onSubmit={handleCreateStaff}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">Add Staff Member</h3>
              <button type="button" onClick={() => setShowStaffModal(false)} className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="font-bold text-slate-700">Full Name *</span>
                <input
                  required
                  value={staffForm.name}
                  onChange={(e) => setStaffForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Rohit Sharma"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none focus:border-[#0D47A1]"
                />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">Email *</span>
                  <input
                    required
                    type="email"
                    value={staffForm.email}
                    onChange={(e) => setStaffForm((f) => ({ ...f, email: e.target.value }))}
                    placeholder="rohit@ncc.com"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none focus:border-[#0D47A1]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">Phone</span>
                  <input
                    value={staffForm.phone}
                    onChange={(e) => setStaffForm((f) => ({ ...f, phone: e.target.value }))}
                    placeholder="9876543210"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none focus:border-[#0D47A1]"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="font-bold text-slate-700">One-Time Password *</span>
                <input
                  required
                  minLength={6}
                  type="password"
                  value={staffForm.password}
                  onChange={(e) => setStaffForm((f) => ({ ...f, password: e.target.value }))}
                  placeholder="Min 6 characters (change on first login)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none focus:border-[#0D47A1]"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-bold text-slate-700">Assign Role *</span>
                <select
                  required
                  value={staffForm.roleId}
                  onChange={(e) => setStaffForm((f) => ({ ...f, roleId: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white outline-none focus:border-[#0D47A1]"
                >
                  <option value="">Choose a role…</option>
                  {nonAsmRoles.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowStaffModal(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-[#0D47A1] hover:bg-[#0A3F91] text-white text-xs font-bold disabled:opacity-60 cursor-pointer">
                {saving ? 'Adding…' : 'Create & Assign'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetFor && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" onClick={() => setResetFor(null)}>
          <form
            onSubmit={handleResetPassword}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-sm p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">Reset Password — {resetFor.name}</h3>
              <button type="button" onClick={() => setResetFor(null)} className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <label className="block space-y-1 text-xs">
              <span className="font-bold text-slate-700">New One-Time Password *</span>
              <input
                required
                minLength={6}
                type="password"
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                placeholder="Min 6 characters"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none focus:border-[#0D47A1]"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setResetFor(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-[#0D47A1] hover:bg-[#0A3F91] text-white text-xs font-bold disabled:opacity-60 cursor-pointer">
                {saving ? 'Resetting…' : 'Reset Password'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default Roles;

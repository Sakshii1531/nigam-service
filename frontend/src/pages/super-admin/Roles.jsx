import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  LockKeyhole,
  MapPin,
  Pencil,
  Plus,
  Search,
  Shield,
  Trash2,
  UserPlus,
  Users,
  X,
  AlertTriangle,
  Building2,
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

function sameKeySet(a, b) {
  if (a.size !== b.size) return false;
  for (const k of a) if (!b.has(k)) return false;
  return true;
}

const EMPTY_STAFF_FORM = {
  id: null,
  name: '',
  email: '',
  phone: '',
  password: '',
  department: '',
  designation: '',
  roleIds: [],
  scopeType: 'all',
  states: [],
  zones: [],
};

const Roles = () => {
  const [tab, setTab] = useState('roles'); // 'roles' | 'staff'
  const [catalog, setCatalog] = useState([]);
  const [meta, setMeta] = useState({ departments: [], designations: [], scopeTypes: [] });
  const [geo, setGeo] = useState({ states: [], cities: [] });
  const [roles, setRoles] = useState([]);
  const [staff, setStaff] = useState([]);
  const [selectedRoleId, setSelectedRoleId] = useState(null);
  const [draftKeys, setDraftKeys] = useState(new Set());
  const [draftMeta, setDraftMeta] = useState({ department: '', designation: '', description: '' });
  const [showAsm, setShowAsm] = useState(false);
  const [roleSearch, setRoleSearch] = useState('');
  const [roleDeptFilter, setRoleDeptFilter] = useState('');
  const [permSearch, setPermSearch] = useState('');
  const [staffSearch, setStaffSearch] = useState('');
  const [staffDeptFilter, setStaffDeptFilter] = useState('');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');

  // Modals
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [newRoleForm, setNewRoleForm] = useState({ name: '', department: '', designation: '', description: '' });
  const [showStaffModal, setShowStaffModal] = useState(false);
  const [staffForm, setStaffForm] = useState(EMPTY_STAFF_FORM);
  const [resetFor, setResetFor] = useState(null);
  const [resetPassword, setResetPassword] = useState('');

  const notify = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3200);
  };

  const applySelectedRole = useCallback((role) => {
    if (!role) {
      setSelectedRoleId(null);
      setDraftKeys(new Set());
      setDraftMeta({ department: '', designation: '', description: '' });
      return;
    }
    setSelectedRoleId(role.id);
    setDraftKeys(new Set(extractKeys(role)));
    setDraftMeta({
      department: role.department || '',
      designation: role.designation || '',
      description: role.description || '',
    });
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [catData, roleData, staffData, metaData, geoData] = await Promise.all([
        apiRequest('/super-admin/roles/permission-catalog', { auth: true }),
        apiRequest('/super-admin/roles', { auth: true }),
        apiRequest('/super-admin/staff', { auth: true }),
        apiRequest('/super-admin/roles/meta', { auth: true }).catch(() => ({})),
        apiRequest('/super-admin/staff/geo-options', { auth: true }).catch(() => ({ states: [], cities: [] })),
      ]);
      const cat = Array.isArray(catData) ? catData : [];
      const rList = Array.isArray(roleData) ? roleData : [];
      const sList = Array.isArray(staffData) ? staffData : [];
      setCatalog(cat);
      setRoles(rList);
      setStaff(sList);
      setMeta({
        departments: Array.isArray(metaData?.departments) ? metaData.departments : [],
        designations: Array.isArray(metaData?.designations) ? metaData.designations : [],
        scopeTypes: Array.isArray(metaData?.scopeTypes) ? metaData.scopeTypes : [
          { value: 'all', label: 'All India (Full Data)' },
          { value: 'state', label: 'State-wise (Multi-State)' },
          { value: 'city', label: 'City / Zone-wise' },
        ],
      });
      setGeo({
        states: Array.isArray(geoData?.states) ? geoData.states : [],
        cities: Array.isArray(geoData?.cities) ? geoData.cities : [],
      });
      setError('');

      const isSystemSuperAdmin = (r) => String(r.name || '').trim().toLowerCase() === 'super admin';
      const nonAsm = rList.filter((r) => !r.isAsmRole && !isSystemSuperAdmin(r));
      const preferred =
        rList.find((r) => r.id === selectedRoleId && !isSystemSuperAdmin(r)) || nonAsm[0] || null;
      applySelectedRole(preferred);
    } catch (err) {
      setError(err.message || 'Could not load roles and permissions.');
    } finally {
      setLoading(false);
    }
  }, [selectedRoleId, applySelectedRole]);

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const allCatalogKeys = useMemo(
    () => new Set(catalog.flatMap((s) => sectionKeys(s))),
    [catalog],
  );

  const totalSubModules = useMemo(
    () => catalog.reduce((sum, s) => sum + (s.pages?.length || 0), 0),
    [catalog],
  );

  const isSystemSuperAdmin = (r) => String(r?.name || '').trim().toLowerCase() === 'super admin';

  const visibleRoles = useMemo(() => {
    const q = roleSearch.trim().toLowerCase();
    return roles.filter((r) => {
      if (isSystemSuperAdmin(r)) return false;
      if (!showAsm && r.isAsmRole) return false;
      if (roleDeptFilter && (r.department || '') !== roleDeptFilter) return false;
      if (q) {
        const hay = `${r.name} ${r.department || ''} ${r.designation || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [roles, showAsm, roleDeptFilter, roleSearch]);

  const nonAsmRoles = useMemo(
    () => roles.filter((r) => !r.isAsmRole && !isSystemSuperAdmin(r)),
    [roles],
  );

  const selectedRole = useMemo(
    () => roles.find((r) => r.id === selectedRoleId) || null,
    [roles, selectedRoleId],
  );

  const isDirty = useMemo(() => {
    if (!selectedRole) return false;
    const savedKeys = new Set(extractKeys(selectedRole));
    if (!sameKeySet(savedKeys, draftKeys)) return true;
    if ((selectedRole.department || '') !== draftMeta.department) return true;
    if ((selectedRole.designation || '') !== draftMeta.designation) return true;
    if ((selectedRole.description || '') !== draftMeta.description) return true;
    return false;
  }, [selectedRole, draftKeys, draftMeta]);

  const selectRole = (role) => {
    if (isDirty && role.id !== selectedRoleId) {
      if (!window.confirm('You have unsaved permission changes. Discard them?')) return;
    }
    applySelectedRole(role);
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

  const clearAllCatalogKeys = () => {
    setDraftKeys((prev) => {
      const next = new Set();
      // Preserve any non-catalog (e.g. legacy ASM zone keys) automatically.
      for (const k of prev) {
        if (!allCatalogKeys.has(k)) next.add(k);
      }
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
        body: {
          permissionKeys: Array.from(draftKeys),
          department: draftMeta.department,
          designation: draftMeta.designation,
          description: draftMeta.description,
        },
      });
      const merged = { ...selectedRole, ...updated, assignedCount: selectedRole.assignedCount, isAsmRole: selectedRole.isAsmRole };
      setRoles((prev) => prev.map((r) => (r.id === selectedRole.id ? merged : r)));
      applySelectedRole(merged);
      notify(`Saved permissions for "${selectedRole.name}". Changes apply immediately.`);
    } catch (err) {
      setError(err.message || 'Could not save permissions.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateRole = async (e) => {
    e.preventDefault();
    const name = newRoleForm.name.trim();
    if (!name) return;
    setSaving(true);
    setError('');
    try {
      // Strictly starts with ZERO permissions — nothing is ever auto-assigned.
      const created = await apiRequest('/super-admin/roles', {
        method: 'POST',
        auth: true,
        body: {
          name,
          department: newRoleForm.department,
          designation: newRoleForm.designation,
          description: newRoleForm.description.trim(),
          permissionKeys: [],
        },
      });
      const shaped = { ...created, assignedCount: 0, isAsmRole: false };
      setRoles((prev) => [shaped, ...prev]);
      applySelectedRole(shaped);
      setNewRoleForm({ name: '', department: '', designation: '', description: '' });
      setShowRoleModal(false);
      notify(`Role "${name}" created with 0 permissions. Tick exact modules below and save.`);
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
        const fallback = next.find((r) => !r.isAsmRole && !isSystemSuperAdmin(r)) || null;
        applySelectedRole(fallback);
      }
      notify(`Deleted role "${role.name}".`);
    } catch (err) {
      setError(err.message || 'Could not delete role.');
    }
  };

  const openCreateStaff = () => {
    setError('');
    setStaffForm({
      ...EMPTY_STAFF_FORM,
      roleIds: nonAsmRoles[0]?.id ? [nonAsmRoles[0].id] : [],
    });
    setShowStaffModal(true);
  };

  const openEditStaff = (member) => {
    setError('');
    const roleIds = Array.isArray(member.roles) && member.roles.length
      ? member.roles.map((r) => r.id)
      : (member.role?.id ? [member.role.id] : []);
    setStaffForm({
      id: member.id,
      name: member.name || '',
      email: member.email || '',
      phone: member.phone || '',
      password: '',
      department: member.department || '',
      designation: member.designation || '',
      roleIds,
      scopeType: member.scopeType || 'all',
      states: Array.isArray(member.states) ? member.states : [],
      zones: Array.isArray(member.zones) ? member.zones.map((z) => z.id || z) : [],
    });
    setShowStaffModal(true);
  };

  const toggleStaffArrayField = (field, value) => {
    setStaffForm((f) => {
      const exists = f[field].includes(value);
      return {
        ...f,
        [field]: exists ? f[field].filter((x) => x !== value) : [...f[field], value],
      };
    });
  };

  const handleSubmitStaff = async (e) => {
    e.preventDefault();
    if (!staffForm.roleIds.length) {
      setError('Select at least one role for this staff member.');
      return;
    }
    if (staffForm.scopeType === 'state' && !staffForm.states.length) {
      setError('Select at least one state for State-wise access.');
      return;
    }
    if (staffForm.scopeType === 'city' && !staffForm.zones.length) {
      setError('Select at least one city for City / Zone-wise access.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload = {
        name: staffForm.name.trim(),
        phone: staffForm.phone.trim() || undefined,
        department: staffForm.department,
        designation: staffForm.designation,
        roleIds: staffForm.roleIds,
        scopeType: staffForm.scopeType,
        states: staffForm.scopeType === 'state' ? staffForm.states : [],
        zones: staffForm.scopeType === 'city' ? staffForm.zones : [],
      };
      if (staffForm.id) {
        const updated = await apiRequest(`/super-admin/staff/${staffForm.id}`, {
          method: 'PATCH',
          auth: true,
          body: payload,
        });
        setStaff((prev) => prev.map((s) => (s.id === staffForm.id ? updated : s)));
        const roleData = await apiRequest('/super-admin/roles', { auth: true });
        if (Array.isArray(roleData)) setRoles(roleData);
        setShowStaffModal(false);
        notify(`Updated "${updated.name}". Changes apply immediately.`);
      } else {
        const created = await apiRequest('/super-admin/staff', {
          method: 'POST',
          auth: true,
          body: {
            ...payload,
            email: staffForm.email.trim(),
            password: staffForm.password,
          },
        });
        setStaff((prev) => [created, ...prev]);
        const roleData = await apiRequest('/super-admin/roles', { auth: true });
        if (Array.isArray(roleData)) setRoles(roleData);
        setShowStaffModal(false);
        notify(`Added staff member "${created.name}".`);
      }
    } catch (err) {
      setError(err.message || 'Could not save staff user.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateStaffStatus = async (staffId, status, msg) => {
    setError('');
    try {
      const updated = await apiRequest(`/super-admin/staff/${staffId}`, {
        method: 'PATCH',
        auth: true,
        body: { status },
      });
      setStaff((prev) => prev.map((s) => (s.id === staffId ? updated : s)));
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
      const roleData = await apiRequest('/super-admin/roles', { auth: true });
      if (Array.isArray(roleData)) setRoles(roleData);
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
          : s.pages.filter((p) =>
              p.label.toLowerCase().includes(q) ||
              s.title.toLowerCase().includes(q) ||
              p.key.toLowerCase().includes(q),
            ),
      }))
      .filter((s) => s.filteredPages.length > 0);
  }, [catalog, permSearch]);

  const filteredStaff = useMemo(() => {
    const q = staffSearch.trim().toLowerCase();
    return staff.filter((s) => {
      if (staffDeptFilter && (s.department || '') !== staffDeptFilter) return false;
      if (!q) return true;
      const roleNames = (s.roles || []).map((r) => r.name).join(' ');
      const scopeText = `${s.scopeType || ''} ${(s.states || []).join(' ')} ${(s.zones || []).map((z) => z.name).join(' ')}`;
      return `${s.name} ${s.email} ${s.department || ''} ${s.designation || ''} ${roleNames} ${scopeText}`.toLowerCase().includes(q);
    });
  }, [staff, staffSearch, staffDeptFilter]);

  const formatScope = (member) => {
    if (member.scopeType === 'state') {
      return member.states?.length ? `States: ${member.states.join(', ')}` : 'State-wise (none)';
    }
    if (member.scopeType === 'city') {
      const names = (member.zones || []).map((z) => z.name).filter(Boolean);
      return names.length ? `Cities: ${names.join(', ')}` : 'City-wise (none)';
    }
    return 'All India';
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex text-slate-800">
      <Sidebar />
      <div className="flex-1 lg:ml-64 min-h-screen flex flex-col min-w-0">
        <Topbar
          title="Roles & Staff Access"
          subtitle={`Centralized department, designation & state-wise RBAC across all ${catalog.length} modules and ${totalSubModules} sub-modules`}
        />

        <main className="p-4 lg:p-6 space-y-5 flex-1">
          {/* Header Row */}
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
                onClick={openCreateStaff}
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

                <div className="space-y-2">
                  <div className="relative">
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                    <input
                      type="text"
                      value={roleSearch}
                      onChange={(e) => setRoleSearch(e.target.value)}
                      placeholder="Filter roles…"
                      className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs outline-none focus:border-[#0D47A1]"
                    />
                  </div>
                  <select
                    value={roleDeptFilter}
                    onChange={(e) => setRoleDeptFilter(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-600 outline-none focus:border-[#0D47A1]"
                  >
                    <option value="">All Departments</option>
                    {meta.departments.map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>

                <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-0.5">
                  {visibleRoles.length === 0 ? (
                    <p className="text-xs text-slate-400 py-6 text-center">No matching roles.</p>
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
                        {(role.department || role.designation) && (
                          <p className="mt-1 text-[10px] font-semibold text-[#0D47A1] truncate">
                            {[role.department, role.designation].filter(Boolean).join(' · ')}
                          </p>
                        )}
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
                    <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
                      <div className="space-y-2 flex-1 min-w-[240px]">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-base font-extrabold text-slate-900">{selectedRole.name}</h2>
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                            {selectedRole.isAsmRole
                              ? 'Zone-scoped ASM'
                              : `${selectedRole.assignedCount || 0} assigned user${selectedRole.assignedCount === 1 ? '' : 's'}`}
                          </span>
                          {isDirty && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                              Unsaved changes
                            </span>
                          )}
                        </div>
                        {!selectedRole.isAsmRole && (
                          <div className="flex flex-wrap gap-2">
                            <select
                              aria-label="Role department"
                              value={draftMeta.department}
                              onChange={(e) => setDraftMeta((m) => ({ ...m, department: e.target.value }))}
                              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700 outline-none focus:border-[#0D47A1]"
                            >
                              <option value="">No department</option>
                              {meta.departments.map((d) => <option key={d} value={d}>{d}</option>)}
                            </select>
                            <select
                              aria-label="Role designation"
                              value={draftMeta.designation}
                              onChange={(e) => setDraftMeta((m) => ({ ...m, designation: e.target.value }))}
                              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700 outline-none focus:border-[#0D47A1]"
                            >
                              <option value="">No designation</option>
                              {meta.designations.map((d) => <option key={d} value={d}>{d}</option>)}
                            </select>
                          </div>
                        )}
                        <p className="text-xs text-slate-500">
                          Only ticked modules appear in the user&apos;s sidebar and backend API access. Zero permissions are auto-assigned.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative">
                          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                          <input
                            type="text"
                            value={permSearch}
                            onChange={(e) => setPermSearch(e.target.value)}
                            placeholder="Search module…"
                            className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs outline-none focus:border-[#0D47A1] w-40"
                          />
                        </div>
                        <span className="text-xs font-bold text-slate-500 tabular-nums">
                          {activeCatalogOnCount} / {allCatalogKeys.size} ON
                        </span>
                        <button
                          type="button"
                          onClick={clearAllCatalogKeys}
                          className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                        >
                          Clear All
                        </button>
                        <button
                          type="button"
                          disabled={saving || !isDirty}
                          onClick={handleSaveRole}
                          className="px-4 py-2 rounded-xl bg-[#0D47A1] hover:bg-[#0A3F91] disabled:opacity-50 text-white text-xs font-bold cursor-pointer shadow-xs"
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
                        const onInSection = sKeys.filter((k) => draftKeys.has(k)).length;
                        const allOn = sKeys.length > 0 && onInSection === sKeys.length;
                        return (
                          <div key={section.id} className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-2.5">
                            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/70">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-xs font-extrabold text-slate-800 truncate">{section.title}</span>
                                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${onInSection > 0 ? 'bg-blue-100 text-[#0D47A1]' : 'bg-slate-200/70 text-slate-500'}`}>
                                  {onInSection}/{sKeys.length}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => toggleSection(section)}
                                className={`text-[11px] font-bold px-2 py-0.5 rounded-md cursor-pointer shrink-0 transition-colors ${
                                  allOn
                                    ? 'bg-[#0D47A1] text-white'
                                    : 'border border-slate-200 bg-white text-slate-500 hover:text-slate-800'
                                }`}
                              >
                                {allOn ? 'Clear' : 'Select All'}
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
                                        <label className="flex items-center gap-1 cursor-pointer select-none min-w-[76px]">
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
                                        <span className="min-w-[76px] text-right text-slate-300">—</span>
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
                    Assign one or multiple roles independently, plus Department, Designation and All-India / State-wise / City-wise scope.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={staffDeptFilter}
                    onChange={(e) => setStaffDeptFilter(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-600 outline-none focus:border-[#0D47A1]"
                  >
                    <option value="">All Departments</option>
                    {meta.departments.map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                  <div className="relative">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                    <input
                      type="text"
                      value={staffSearch}
                      onChange={(e) => setStaffSearch(e.target.value)}
                      placeholder="Search name, email, role, state…"
                      className="pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-[#0D47A1] min-w-[230px]"
                    />
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs min-w-[880px]">
                  <thead className="bg-slate-50 text-slate-500 uppercase border-b border-slate-100 text-[10.5px]">
                    <tr>
                      <th className="px-4 py-3 font-black">Staff Member</th>
                      <th className="px-4 py-3 font-black">Dept &amp; Designation</th>
                      <th className="px-4 py-3 font-black">Assigned Role(s)</th>
                      <th className="px-4 py-3 font-black">Data Scope</th>
                      <th className="px-4 py-3 font-black">Status</th>
                      <th className="px-4 py-3 font-black text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredStaff.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-12 text-center text-slate-400 font-semibold">
                          No staff users match this filter. Click <strong>+ Add Staff Member</strong> to create one.
                        </td>
                      </tr>
                    ) : filteredStaff.map((member) => (
                      <tr key={member.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <p className="font-bold text-slate-900">{member.name}</p>
                          <p className="text-slate-500">{member.email}</p>
                          {member.phone && <p className="text-[11px] text-slate-400">{member.phone}</p>}
                        </td>
                        <td className="px-4 py-3">
                          {member.department || member.designation ? (
                            <div className="space-y-0.5">
                              <p className="font-semibold text-slate-800 inline-flex items-center gap-1">
                                <Building2 size={11} className="text-slate-400" />
                                {member.department || '—'}
                              </p>
                              <p className="text-[11px] text-slate-500">{member.designation || '—'}</p>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1 max-w-[220px]">
                            {(member.roles?.length ? member.roles : (member.role ? [member.role] : [])).map((r) => (
                              <span key={r.id} className="px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-[#0D47A1] text-[10.5px] font-bold">
                                {r.name}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold border ${
                            member.scopeType === 'all' || !member.scopeType
                              ? 'bg-slate-50 text-slate-700 border-slate-200'
                              : 'bg-indigo-50 text-indigo-800 border-indigo-200'
                          }`}>
                            <MapPin size={11} />
                            {formatScope(member)}
                          </span>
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
                              onClick={() => openEditStaff(member)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-xs font-bold text-[#0D47A1] hover:bg-blue-100 cursor-pointer"
                            >
                              <Pencil size={12} /> Edit
                            </button>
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
                                handleUpdateStaffStatus(
                                  member.id,
                                  member.status === 'Active' ? 'Suspended' : 'Active',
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
            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="font-bold text-slate-700">Role Name *</span>
                <input
                  required
                  autoFocus
                  value={newRoleForm.name}
                  onChange={(e) => setNewRoleForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. RSM UP 1"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none focus:border-[#0D47A1]"
                />
              </label>
              <details className="rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2">
                <summary className="cursor-pointer select-none font-bold text-slate-600 hover:text-slate-900">
                  Optional: Department &amp; Designation
                </summary>
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="font-bold text-slate-700">Department</span>
                    <select
                      value={newRoleForm.department}
                      onChange={(e) => setNewRoleForm((f) => ({ ...f, department: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white outline-none focus:border-[#0D47A1]"
                    >
                      <option value="">Select department</option>
                      {meta.departments.map((d) => <option key={d} value={d}>{d}</option>)}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="font-bold text-slate-700">Designation</span>
                    <select
                      value={newRoleForm.designation}
                      onChange={(e) => setNewRoleForm((f) => ({ ...f, designation: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white outline-none focus:border-[#0D47A1]"
                    >
                      <option value="">Select designation</option>
                      {meta.designations.map((d) => <option key={d} value={d}>{d}</option>)}
                    </select>
                  </label>
                </div>
              </details>
              <label className="block space-y-1">
                <span className="font-bold text-slate-700">Description (optional)</span>
                <input
                  value={newRoleForm.description}
                  onChange={(e) => setNewRoleForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Short note about responsibilities"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none focus:border-[#0D47A1]"
                />
              </label>
              <p className="rounded-xl border border-blue-100 bg-blue-50/70 px-3 py-2 text-[11px] text-[#0D47A1]">
                Starts with <strong>0 permissions</strong>. Nothing is automatically assigned — you choose the exact modules next.
              </p>
            </div>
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

      {/* Add / Edit Staff Modal */}
      {showStaffModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" onClick={() => setShowStaffModal(false)}>
          <form
            onSubmit={handleSubmitStaff}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-xl max-h-[90vh] flex flex-col"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <h3 className="text-base font-extrabold text-slate-900">
                {staffForm.id ? 'Edit Staff Member' : 'Add Staff Member'}
              </h3>
              <button type="button" onClick={() => setShowStaffModal(false)} className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer">
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">Phone</span>
                  <input
                    value={staffForm.phone}
                    onChange={(e) => setStaffForm((f) => ({ ...f, phone: e.target.value }))}
                    placeholder="9876543210"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none focus:border-[#0D47A1]"
                  />
                </label>
                {!staffForm.id && (
                  <>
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
                      <span className="font-bold text-slate-700">Temporary Password *</span>
                      <input
                        required
                        type="password"
                        minLength={6}
                        value={staffForm.password}
                        onChange={(e) => setStaffForm((f) => ({ ...f, password: e.target.value }))}
                        placeholder="Min 6 characters"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none focus:border-[#0D47A1]"
                      />
                    </label>
                  </>
                )}
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">Department</span>
                  <select
                    value={staffForm.department}
                    onChange={(e) => setStaffForm((f) => ({ ...f, department: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white outline-none focus:border-[#0D47A1]"
                  >
                    <option value="">Select department</option>
                    {meta.departments.map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">Designation</span>
                  <select
                    value={staffForm.designation}
                    onChange={(e) => setStaffForm((f) => ({ ...f, designation: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white outline-none focus:border-[#0D47A1]"
                  >
                    <option value="">Select designation</option>
                    {meta.designations.map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                </label>
              </div>

              <div className="space-y-2">
                <span className="font-bold text-slate-700 block">Assigned Role(s) * <span className="font-normal text-slate-400">(select one or more)</span></span>
                <div className="max-h-36 overflow-y-auto rounded-xl border border-slate-200 p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-1.5 bg-slate-50/60">
                  {nonAsmRoles.map((r) => {
                    const checked = staffForm.roleIds.includes(r.id);
                    return (
                      <label key={r.id} className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 cursor-pointer border ${checked ? 'border-[#0D47A1] bg-blue-50 text-[#0D47A1]' : 'border-transparent hover:bg-white text-slate-700'}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleStaffArrayField('roleIds', r.id)}
                          className="accent-[#0D47A1]"
                        />
                        <span className="truncate font-semibold">{r.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <span className="font-bold text-slate-700 block">Data Access Scope</span>
                <div className="grid grid-cols-3 gap-2">
                  {meta.scopeTypes.map((st) => (
                    <button
                      key={st.value}
                      type="button"
                      onClick={() => setStaffForm((f) => ({ ...f, scopeType: st.value }))}
                      className={`px-3 py-2 rounded-xl border text-[11px] font-bold cursor-pointer transition-colors ${
                        staffForm.scopeType === st.value
                          ? 'border-[#0D47A1] bg-blue-50 text-[#0D47A1]'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>

                {staffForm.scopeType === 'state' && (
                  <div className="rounded-xl border border-slate-200 p-2.5 bg-slate-50/60 space-y-1.5">
                    <p className="text-[11px] font-semibold text-slate-500">Select one or more states:</p>
                    {geo.states.length === 0 ? (
                      <p className="text-[11px] text-amber-700">No active states found in Cities &amp; Territories.</p>
                    ) : (
                      <div className="max-h-32 overflow-y-auto flex flex-wrap gap-1.5">
                        {geo.states.map((st) => {
                          const checked = staffForm.states.includes(st);
                          return (
                            <label key={st} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold cursor-pointer ${checked ? 'border-[#0D47A1] bg-[#0D47A1] text-white' : 'border-slate-200 bg-white text-slate-700'}`}>
                              <input
                                type="checkbox"
                                className="sr-only"
                                checked={checked}
                                onChange={() => toggleStaffArrayField('states', st)}
                              />
                              {st}
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {staffForm.scopeType === 'city' && (
                  <div className="rounded-xl border border-slate-200 p-2.5 bg-slate-50/60 space-y-1.5">
                    <p className="text-[11px] font-semibold text-slate-500">Select one or more cities:</p>
                    {geo.cities.length === 0 ? (
                      <p className="text-[11px] text-amber-700">No active cities found in Cities &amp; Territories.</p>
                    ) : (
                      <div className="max-h-36 overflow-y-auto flex flex-wrap gap-1.5">
                        {geo.cities.map((c) => {
                          const checked = staffForm.zones.includes(c.id);
                          return (
                            <label key={c.id} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold cursor-pointer ${checked ? 'border-[#0D47A1] bg-[#0D47A1] text-white' : 'border-slate-200 bg-white text-slate-700'}`}>
                              <input
                                type="checkbox"
                                className="sr-only"
                                checked={checked}
                                onChange={() => toggleStaffArrayField('zones', c.id)}
                              />
                              {c.name}{c.state ? ` (${c.state})` : ''}
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-slate-100">
              <button type="button" onClick={() => setShowStaffModal(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-[#0D47A1] hover:bg-[#0A3F91] text-white text-xs font-bold disabled:opacity-60 cursor-pointer">
                {saving ? 'Saving…' : staffForm.id ? 'Save Changes' : 'Add Staff Member'}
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
              <h3 className="text-base font-extrabold text-slate-900">Reset Password</h3>
              <button type="button" onClick={() => setResetFor(null)} className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <p className="text-xs text-slate-500">Set a new one-time password for <strong>{resetFor.name}</strong>.</p>
            <input
              required
              autoFocus
              type="password"
              minLength={6}
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
              placeholder="New temporary password (min 6 chars)"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-[#0D47A1]"
            />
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

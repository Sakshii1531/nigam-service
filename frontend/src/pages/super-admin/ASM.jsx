import { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import Sidebar from '../../components/super-admin/Sidebar';
import Topbar from '../../components/super-admin/Topbar';
import { 
  Users, 
  UserPlus, 
  Search, 
  Mail, 
  Phone, 
  Star, 
  MapPin,
  Edit,
  Trash2,
  CheckCircle2,
  TrendingUp,
  Eye,
  X,
  ArrowLeftRight
} from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';
import AsmAreaFields, { DEFAULT_ASM_PERMISSIONS } from '../../components/super-admin/AsmAreaFields';

function shape(asm) {
  return {
    id: asm.id,
    rawCityId: asm.city?._id || asm.city?.id || asm.city || '',
    name: asm.name,
    email: asm.email || '—',
    phone: asm.phone || '—',
    city: asm.city?.name || 'Unassigned',
    cityState: asm.city?.state || '',
    zones: asm.zones || [],
    rating: asm.rating ?? 0,
    permissions: asm.permissions || [],
  };
}

const ASM = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCity, setSelectedCity] = useState('All Cities');
  const [asms, setAsms] = useState([]);
  const [cities, setCities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  // Deep-linked here from a service provider's row/profile (?asm=<id>) — see
  // the effect below, which opens straight into editing that one ASM and
  // leaves the row lit for a moment so the landing isn't disorienting.
  const [highlightedAsmId, setHighlightedAsmId] = useState(null);

  // Modal State for Create
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [newAsmName, setNewAsmName] = useState('');
  const [newAsmEmail, setNewAsmEmail] = useState('');
  const [newAsmPhone, setNewAsmPhone] = useState('');
  const [newAsmCity, setNewAsmCity] = useState('');
  const [newAsmPassword, setNewAsmPassword] = useState('');
  const [newAsmZones, setNewAsmZones] = useState([]);
  const [newAsmPermissions, setNewAsmPermissions] = useState(DEFAULT_ASM_PERMISSIONS);

  // Modal State for Edit
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingAsmId, setEditingAsmId] = useState(null);
  const [editAsmName, setEditAsmName] = useState('');
  const [editAsmEmail, setEditAsmEmail] = useState('');
  const [editAsmPhone, setEditAsmPhone] = useState('');
  const [editAsmCity, setEditAsmCity] = useState('');
  const [editAsmPassword, setEditAsmPassword] = useState('');
  const [editAsmZones, setEditAsmZones] = useState([]);
  const [editAsmPermissions, setEditAsmPermissions] = useState(DEFAULT_ASM_PERMISSIONS);

  // Modal State for 1-click Zone Transfer
  const [isTransferOpen, setIsTransferOpen] = useState(false);
  const [transferCityId, setTransferCityId] = useState('');
  const [transferToAsmId, setTransferToAsmId] = useState('');
  const [transferError, setTransferError] = useState('');
  const [transferring, setTransferring] = useState(false);

  // Which other manager each city belongs to, so it can't be given twice.
  const ownersExcept = (id) => Object.fromEntries(asms.filter((a) => a.id !== id).flatMap((a) => [[a.rawCityId, a.name], ...a.zones.map((z) => [z.id || z._id, a.name])]));

  const showToast = (msg) => {
    setSuccessMessage(msg);
    setTimeout(() => setSuccessMessage(''), 3500);
  };

  const loadData = async () => {
    try {
      setLoading(true);
      const [asmData, cityData] = await Promise.all([
        apiRequest('/super-admin/asms', { auth: true }),
        apiRequest('/super-admin/cities', { auth: true }),
      ]);
      setAsms((Array.isArray(asmData) ? asmData : []).map(shape));
      const cityList = Array.isArray(cityData) ? cityData : [];
      setCities(cityList);
      if (cityList.length && !newAsmCity) setNewAsmCity(cityList[0].id);
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load ASMs.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Prevent background page scrolling when modal dialog is active
  useEffect(() => {
    if (isModalOpen || isEditModalOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isModalOpen, isEditModalOpen]);

  const handleAddAsm = async (e) => {
    e.preventDefault();
    if (!newAsmCity) {
      setFormError('Create a city first — an ASM must be assigned to one.');
      return;
    }
    if (newAsmPassword.length < 6) {
      setFormError('Set a temporary password of at least 6 characters — the ASM replaces it themselves on first login.');
      return;
    }
    setSaving(true);
    try {
      const created = await apiRequest('/super-admin/asms', {
        method: 'POST',
        auth: true,
        body: { name: newAsmName, email: newAsmEmail, phone: newAsmPhone, city: newAsmCity, zones: newAsmZones, password: newAsmPassword, permissions: newAsmPermissions },
      });
      const cityObj = cities.find(c => c.id === newAsmCity);
      setAsms(prev => [...prev, shape({ ...created, city: created.city?.name ? created.city : cityObj })]);

      setNewAsmName('');
      setNewAsmEmail('');
      setNewAsmPhone('');
      setNewAsmCity(cities[0]?.id || '');
      setNewAsmPassword('');
      setNewAsmZones([]);
      setNewAsmPermissions(DEFAULT_ASM_PERMISSIONS);
      setIsModalOpen(false);
      setError('');
      showToast('New Area Service Manager added successfully!');
    } catch (err) {
      setFormError(`Could not create ASM: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = (asm) => {
    setEditingAsmId(asm.id);
    setEditAsmName(asm.name === '—' ? '' : asm.name);
    setEditAsmEmail(asm.email === '—' ? '' : asm.email);
    setEditAsmPhone(asm.phone === '—' ? '' : asm.phone);
    const matchedCity = cities.find(c => c.name === asm.city || c.id === asm.rawCityId);
    setEditAsmCity(matchedCity?.id || cities[0]?.id || '');
    setEditAsmPassword('');
    setEditAsmZones(asm.zones.map((z) => z.id || z._id));
    setEditAsmPermissions(asm.permissions || []);
    setFormError('');
    setIsEditModalOpen(true);
  };

  // Deep link from Service Provider Management (?asm=<id> on the row's ASM
  // Manager link, or the detail page). Waits on `asms` so it fires once the
  // list has actually loaded, opens straight into editing that one ASM, and
  // strips the param afterward so a refresh/back-nav doesn't reopen it.
  useEffect(() => {
    if (!asms.length) return;
    const params = new URLSearchParams(location.search);
    const targetId = params.get('asm');
    if (!targetId) return;

    const target = asms.find((a) => a.id === targetId);
    navigate(location.pathname, { replace: true });
    if (!target) {
      setError('That ASM no longer exists — they may have been reassigned or removed.');
      return;
    }
    openEditModal(target);
    setHighlightedAsmId(targetId);
    setTimeout(() => setHighlightedAsmId(null), 2500);
  }, [asms]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleEditAsm = async (e) => {
    e.preventDefault();
    if (editAsmPassword && editAsmPassword.length < 6) {
      setFormError('New temporary password must be at least 6 characters.');
      return;
    }
    setSaving(true);
    try {
      const updated = await apiRequest(`/super-admin/asms/${editingAsmId}`, {
        method: 'PUT',
        auth: true,
        body: {
          name: editAsmName,
          email: editAsmEmail,
          phone: editAsmPhone,
          city: editAsmCity,
          zones: editAsmZones,
          permissions: editAsmPermissions,
          // Only sent when the super-admin actually typed a new one — leaves
          // the ASM's existing password untouched otherwise. Also resets to
          // temporary (asm.service.js's updateAsm sets mustChangePassword
          // again), so the ASM sets their own again on next login.
          ...(editAsmPassword ? { password: editAsmPassword } : {}),
        },
      });
      const cityObj = cities.find(c => c.id === editAsmCity);
      setAsms(prev => prev.map(a => a.id === editingAsmId ? shape({ ...updated, city: updated.city?.name ? updated.city : cityObj }) : a));
      setIsEditModalOpen(false);
      showToast('ASM details updated successfully!');
    } catch (err) {
      setFormError(`Could not update ASM: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleTransferZone = async (e) => {
    e.preventDefault();
    if (!transferCityId || !transferToAsmId) {
      setTransferError('Select both a zone city and a target ASM.');
      return;
    }
    setTransferring(true);
    setTransferError('');
    try {
      const res = await apiRequest('/super-admin/asms/transfer-zone', {
        method: 'POST',
        auth: true,
        body: { cityId: transferCityId, toAsmId: transferToAsmId },
      });
      await loadData();
      setIsTransferOpen(false);
      setTransferCityId('');
      setTransferToAsmId('');
      showToast(
        res?.fromAsm
          ? `Transferred ${res.city?.name} from ${res.fromAsm.name} to ${res.toAsm?.name}.`
          : `Assigned ${res?.city?.name} to ${res?.toAsm?.name}.`
      );
    } catch (err) {
      setTransferError(err.message || 'Could not transfer zone.');
    } finally {
      setTransferring(false);
    }
  };

  const handleDeleteAsm = async (id, name) => {
    if (!window.confirm(`Are you sure you want to remove ${name}?`)) return;
    try {
      await apiRequest(`/super-admin/asms/${id}`, {
        method: 'DELETE',
        auth: true,
      });
      setAsms(prev => prev.filter(a => a.id !== id));
      showToast(`ASM ${name} removed successfully.`);
    } catch (err) {
      setError(`Could not delete ASM: ${err.message}`);
    }
  };

  const q = searchQuery.toLowerCase();
  const filteredAsms = asms.filter(asm => {
    const matchesSearch = asm.name.toLowerCase().includes(q) || asm.email.toLowerCase().includes(q);
    const matchesCity = selectedCity === 'All Cities' || asm.city === selectedCity || asm.zones.some((z) => z.name === selectedCity);
    return matchesSearch && matchesCity;
  });

  const activeCities = new Set(asms.flatMap(a => [a.city, ...a.zones.map(z => z.name)]).filter(c => c !== 'Unassigned' && c !== '—')).size;
  const avgRating = asms.length
    ? (asms.reduce((acc, a) => acc + a.rating, 0) / asms.length).toFixed(1)
    : '0.0';

  const getInitials = (name) => {
    if (!name || name === '—') return 'AS';
    return name
      .split(' ')
      .map((part) => part[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex text-slate-800 relative">
      <Sidebar />
      
      <div className="flex-1 ml-64 min-h-screen flex flex-col min-w-0">
        <Topbar title="ASM Management" subtitle="Manage Area Service Managers (ASMs) across regions" />
        
        <div className="p-6 space-y-6 flex-1 bg-[#F8FAFC]">
          
          {/* Top Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs hover:shadow-md transition-all duration-200 flex items-center justify-between group">
              <div>
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Total ASMs</p>
                <h3 className="text-2xl font-black text-slate-900 mt-1">{asms.length}</h3>
                <span className="text-[11px] font-semibold text-slate-500 mt-1 inline-block">Regional managers</span>
              </div>
              <div className="w-12 h-12 rounded-xl bg-blue-50 text-[#0D47A1] flex items-center justify-center group-hover:scale-105 transition-transform">
                <Users size={22} />
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs hover:shadow-md transition-all duration-200 flex items-center justify-between group">
              <div>
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Active Cities</p>
                <h3 className="text-2xl font-black text-slate-900 mt-1">{activeCities}</h3>
                <span className="text-[11px] font-semibold text-slate-500 mt-1 inline-block">Covered territories</span>
              </div>
              <div className="w-12 h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                <MapPin size={22} />
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs hover:shadow-md transition-all duration-200 flex items-center justify-between group">
              <div>
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Avg Performance</p>
                <h3 className="text-2xl font-black text-amber-600 mt-1 flex items-center gap-1.5">
                  {avgRating} <Star size={18} className="fill-amber-500 text-amber-500" />
                </h3>
                <span className="text-[11px] font-semibold text-slate-500 mt-1 inline-block">Overall rating</span>
              </div>
              <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                <TrendingUp size={22} />
              </div>
            </div>
          </div>

          {/* Search & Filter Toolbar */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200/80 flex flex-wrap gap-4 items-center justify-between shadow-xs">
            <div className="flex flex-wrap gap-3 items-center flex-1">
              <div className="relative w-72">
                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input 
                  type="text" 
                  placeholder="Search ASM name or email..." 
                  className="w-full pl-10 pr-4 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-[#0D47A1] focus:border-[#0D47A1] outline-none text-xs font-semibold bg-[#F8FAFC] text-slate-800 transition-all placeholder:text-slate-400"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <select 
                value={selectedCity} 
                onChange={(e) => setSelectedCity(e.target.value)}
                className="text-xs font-semibold border border-slate-200 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-[#0D47A1] bg-[#F8FAFC] text-slate-700 cursor-pointer"
              >
                <option>All Cities</option>
                {cities.map(city => (
                  <option key={city.id} value={city.name}>{city.name}</option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setTransferError('');
                  setTransferCityId('');
                  setTransferToAsmId('');
                  setIsTransferOpen(true);
                }}
                className="bg-white hover:bg-slate-50 text-[#0D47A1] border border-blue-200 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer"
              >
                <ArrowLeftRight size={15} /> Transfer Zone
              </button>
              <button 
                onClick={() => { setFormError(''); setIsModalOpen(true); }}
                className="bg-[#0D47A1] hover:bg-blue-700 text-white px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer shadow-xs hover:shadow-md"
              >
                <UserPlus size={16} /> Add New ASM
              </button>
            </div>
          </div>

          {/* Data Table */}
          <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-slate-200/80 text-slate-400 text-[11px] font-black tracking-wider uppercase">
                    <th className="py-3.5 px-6">ASM Details</th>
                    <th className="py-3.5 px-4">Contact Details</th>
                    <th className="py-3.5 px-4">Base City</th>
                    <th className="py-3.5 px-4">Assigned Zones</th>
                    <th className="py-3.5 px-4">Performance</th>
                    <th className="py-3.5 px-6 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs font-medium">
                  {filteredAsms.map((asm) => (
                    <tr
                      key={asm.id}
                      id={`asm-row-${asm.id}`}
                      className={`hover:bg-slate-50/80 transition-colors group ${
                        highlightedAsmId === asm.id ? 'bg-blue-50 ring-2 ring-inset ring-[#0D47A1]/30' : ''
                      }`}
                    >
                      {/* Name & Avatar */}
                      <td className="py-4 px-6">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-full bg-[#0D47A1] text-white flex items-center justify-center font-bold text-xs shadow-xs shrink-0">
                            {getInitials(asm.name)}
                          </div>
                          <div>
                            <p className="font-bold text-slate-900 text-sm group-hover:text-[#0D47A1] transition-colors">{asm.name}</p>
                            <span className="text-[10px] text-slate-400 font-mono">ID: {asm.id}</span>
                          </div>
                        </div>
                      </td>

                      {/* Contact Details */}
                      <td className="py-4 px-4 space-y-1">
                        <p className="flex items-center gap-1.5 text-xs text-slate-600 font-medium">
                          <Mail size={13} className="text-slate-400" /> {asm.email}
                        </p>
                        <p className="flex items-center gap-1.5 text-xs text-slate-600 font-medium">
                          <Phone size={13} className="text-slate-400" /> {asm.phone}
                        </p>
                      </td>

                      {/* Base City */}
                      <td className="py-4 px-4">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ${
                          asm.city !== 'Unassigned' && asm.city !== '—'
                            ? 'bg-blue-50 text-[#0D47A1] border border-blue-100'
                            : 'bg-slate-100 text-slate-500'
                        }`}>
                          <MapPin size={12} className={asm.city !== 'Unassigned' && asm.city !== '—' ? 'text-[#0D47A1]' : 'text-slate-400'} /> 
                          {asm.city}
                        </span>
                        {asm.cityState && <p className="mt-1 text-[10px] font-medium text-slate-400 pl-1">{asm.cityState}</p>}
                      </td>

                      {/* Assigned Zones */}
                      <td className="py-4 px-4">
                        {asm.zones.length > 0 ? (
                          <div className="flex flex-wrap gap-1 max-w-[200px]">
                            {asm.zones.map((z) => (
                              <span key={z.id || z._id || z.name} className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold">
                                {z.name}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">None</span>
                        )}
                      </td>

                      {/* Rating / Performance */}
                      <td className="py-4 px-4">
                        <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200/60 text-amber-700 font-bold text-xs">
                          <Star size={13} className="fill-amber-500 text-amber-500" /> 
                          <span>{asm.rating}</span>
                        </div>
                      </td>

                      {/* Actions */}
                      <td className="py-4 px-6 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            onClick={() => navigate(`/super-admin/asm/${asm.id}`)}
                            className="p-2 text-slate-500 hover:text-[#0D47A1] hover:bg-blue-50 rounded-xl transition-all cursor-pointer border border-transparent hover:border-blue-100"
                            title="View ASM Details"
                          >
                            <Eye size={15} />
                          </button>
                          <button
                            onClick={() => openEditModal(asm)}
                            className="p-2 text-slate-500 hover:text-[#0D47A1] hover:bg-blue-50 rounded-xl transition-all cursor-pointer border border-transparent hover:border-blue-100"
                            title="Edit ASM Details"
                          >
                            <Edit size={15} />
                          </button>
                          <button
                            onClick={() => handleDeleteAsm(asm.id, asm.name)}
                            className="p-2 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all cursor-pointer border border-transparent hover:border-red-100"
                            title="Delete ASM"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {loading && (
              <div className="text-center py-12 text-slate-400 font-semibold text-xs flex items-center justify-center gap-2">
                <div className="w-4 h-4 border-2 border-[#0D47A1] border-t-transparent rounded-full animate-spin"></div>
                Loading Area Service Managers...
              </div>
            )}

            {!loading && error && (
              <div className="text-center py-12 text-red-600 font-semibold text-xs">{error}</div>
            )}

            {!loading && !error && filteredAsms.length === 0 && (
              <div className="text-center py-12 text-slate-400">
                <Users size={40} className="mx-auto mb-2 opacity-30" />
                <p className="text-sm font-bold text-slate-700">No ASMs Found</p>
                <p className="text-xs text-slate-400 mt-1">Try adjusting your search filter or add a new ASM.</p>
              </div>
            )}
          </div>

        </div>
      </div>

      {/* Form Modal for Add ASM */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 animate-in fade-in duration-200 p-4 text-left">
          <form onSubmit={handleAddAsm} autoComplete="off" className="bg-white rounded-2xl border border-slate-100 shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
            {/* Sticky Header */}
            <div className="flex justify-between items-center border-b border-slate-100 px-6 py-4 shrink-0">
              <div>
                <h3 className="font-extrabold text-base text-slate-900">Add New Area Manager</h3>
                <p className="text-xs text-slate-500 font-medium">Create an ASM account and assign base city &amp; zones</p>
              </div>
              <button 
                type="button"
                onClick={() => setIsModalOpen(false)} 
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            
            {/* Scrollable Body */}
            <div className="p-6 overflow-y-auto flex-1 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wide mb-1">Full Name *</label>
                  <input 
                    type="text" 
                    required
                    autoComplete="off"
                    placeholder="e.g. Rajesh Kumar" 
                    className="w-full border border-slate-200 px-3 py-2 rounded-xl outline-none focus:ring-2 focus:ring-[#0D47A1] text-xs font-semibold text-slate-800"
                    value={newAsmName}
                    onChange={(e) => setNewAsmName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wide mb-1">Phone Number *</label>
                  <input 
                    type="tel" 
                    required
                    autoComplete="off"
                    placeholder="e.g. +91 98765 43210" 
                    className="w-full border border-slate-200 px-3 py-2 rounded-xl outline-none focus:ring-2 focus:ring-[#0D47A1] text-xs font-semibold text-slate-800"
                    value={newAsmPhone}
                    onChange={(e) => setNewAsmPhone(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wide mb-1">Email Address *</label>
                  <input 
                    type="email" 
                    required
                    autoComplete="new-email"
                    placeholder="e.g. name@ncc.com" 
                    className="w-full border border-slate-200 px-3 py-2 rounded-xl outline-none focus:ring-2 focus:ring-[#0D47A1] text-xs font-semibold text-slate-800"
                    value={newAsmEmail}
                    onChange={(e) => setNewAsmEmail(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wide mb-1">One-Time Password *</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    placeholder="At least 6 characters"
                    className="w-full border border-slate-200 px-3 py-2 rounded-xl outline-none focus:ring-2 focus:ring-[#0D47A1] text-xs font-semibold text-slate-800"
                    value={newAsmPassword}
                    onChange={(e) => setNewAsmPassword(e.target.value)}
                  />
                </div>
              </div>
              
              <AsmAreaFields cities={cities} city={newAsmCity} setCity={setNewAsmCity} zones={newAsmZones} setZones={setNewAsmZones} permissions={newAsmPermissions} setPermissions={setNewAsmPermissions} owners={ownersExcept(null)} />

              {formError && <p role="alert" className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">{formError}</p>}
            </div>

            {/* Sticky Footer */}
            <div className="flex items-center justify-between gap-2 px-6 py-3.5 border-t border-slate-100 bg-slate-50/70 shrink-0">
              <p className="text-[10px] text-slate-400 hidden sm:block">First login forces the ASM to set their own password.</p>
              <div className="flex gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 bg-white hover:bg-slate-100 rounded-xl transition-colors cursor-pointer border border-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-xs font-bold bg-[#0D47A1] text-white rounded-xl hover:bg-blue-700 transition-colors cursor-pointer shadow-xs disabled:opacity-60"
                >
                  {saving ? 'Saving…' : 'Save ASM'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Form Modal for Edit ASM */}
      {isEditModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 animate-in fade-in duration-200 p-4 text-left">
          <form onSubmit={handleEditAsm} autoComplete="off" className="bg-white rounded-2xl border border-slate-100 shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
            {/* Sticky Header */}
            <div className="flex justify-between items-center border-b border-slate-100 px-6 py-4 shrink-0">
              <div>
                <h3 className="font-extrabold text-base text-slate-900">Edit Area Manager</h3>
                <p className="text-xs text-slate-500 font-medium">Update ASM profile information and territory</p>
              </div>
              <button 
                type="button"
                onClick={() => setIsEditModalOpen(false)} 
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            
            {/* Scrollable Body */}
            <div className="p-6 overflow-y-auto flex-1 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wide mb-1">Full Name *</label>
                  <input 
                    type="text" 
                    required
                    autoComplete="off"
                    placeholder="e.g. Rajesh Kumar" 
                    className="w-full border border-slate-200 px-3 py-2 rounded-xl outline-none focus:ring-2 focus:ring-[#0D47A1] text-xs font-semibold text-slate-800"
                    value={editAsmName}
                    onChange={(e) => setEditAsmName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wide mb-1">Phone Number *</label>
                  <input 
                    type="tel" 
                    required
                    autoComplete="off"
                    placeholder="e.g. +91 98765 43210" 
                    className="w-full border border-slate-200 px-3 py-2 rounded-xl outline-none focus:ring-2 focus:ring-[#0D47A1] text-xs font-semibold text-slate-800"
                    value={editAsmPhone}
                    onChange={(e) => setEditAsmPhone(e.target.value)}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wide mb-1">Email Address *</label>
                  <input 
                    type="email" 
                    required
                    autoComplete="new-email"
                    placeholder="e.g. name@ncc.com" 
                    className="w-full border border-slate-200 px-3 py-2 rounded-xl outline-none focus:ring-2 focus:ring-[#0D47A1] text-xs font-semibold text-slate-800"
                    value={editAsmEmail}
                    onChange={(e) => setEditAsmEmail(e.target.value)}
                  />
                </div>
              </div>
              
              <AsmAreaFields cities={cities} city={editAsmCity} setCity={setEditAsmCity} zones={editAsmZones} setZones={setEditAsmZones} permissions={editAsmPermissions} setPermissions={setEditAsmPermissions} owners={ownersExcept(editingAsmId)} />

              <div className="pt-2 border-t border-slate-100">
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wide mb-1">Issue New One-Time Password (optional)</label>
                <input
                  type="password"
                  minLength={6}
                  autoComplete="new-password"
                  placeholder="Leave blank to keep the current password"
                  className="w-full border border-slate-200 px-3 py-2 rounded-xl outline-none focus:ring-2 focus:ring-[#0D47A1] text-xs font-semibold text-slate-800"
                  value={editAsmPassword}
                  onChange={(e) => setEditAsmPassword(e.target.value)}
                />
              </div>

              {formError && <p role="alert" className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">{formError}</p>}
            </div>

            {/* Sticky Footer */}
            <div className="flex items-center justify-between gap-2 px-6 py-3.5 border-t border-slate-100 bg-slate-50/70 shrink-0">
              <p className="text-[10px] text-slate-400 hidden sm:block">Setting a new password forces a reset on next login.</p>
              <div className="flex gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 bg-white hover:bg-slate-100 rounded-xl transition-colors cursor-pointer border border-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-xs font-bold bg-[#0D47A1] text-white rounded-xl hover:bg-blue-700 transition-colors cursor-pointer shadow-xs disabled:opacity-60"
                >
                  {saving ? 'Updating…' : 'Update ASM'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Success Toast */}
      {/* Toast Notification */}
      {isTransferOpen && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <ArrowLeftRight size={17} className="text-[#0D47A1]" /> Transfer Operational Zone
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Move a zone to another ASM. Past bookings &amp; historical records stay completely safe.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsTransferOpen(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
              >
                <X size={16} />
              </button>
            </div>

            {transferError && (
              <div className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                {transferError}
              </div>
            )}

            <form onSubmit={handleTransferZone} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Zone City *</label>
                <select
                  value={transferCityId}
                  onChange={(e) => setTransferCityId(e.target.value)}
                  className="w-full border border-slate-200 p-2.5 rounded-xl outline-none focus:ring-2 focus:ring-[#0D47A1] text-xs font-semibold text-slate-800 bg-white"
                  required
                >
                  <option value="">Select zone to transfer...</option>
                  {cities.map((c) => {
                    const currentOwner = asms.find((a) => a.rawCityId === c.id || a.zones.some((z) => (z.id || z._id) === c.id));
                    const isBase = currentOwner?.rawCityId === c.id;
                    return (
                      <option key={c.id} value={c.id} disabled={isBase}>
                        {c.name}{c.state ? ` (${c.state})` : ''}
                        {currentOwner ? (isBase ? ` — Base city of ${currentOwner.name}` : ` — Currently: ${currentOwner.name}`) : ' — Unassigned'}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Assign to ASM *</label>
                <select
                  value={transferToAsmId}
                  onChange={(e) => setTransferToAsmId(e.target.value)}
                  className="w-full border border-slate-200 p-2.5 rounded-xl outline-none focus:ring-2 focus:ring-[#0D47A1] text-xs font-semibold text-slate-800 bg-white"
                  required
                >
                  <option value="">Select target ASM...</option>
                  {asms.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.city})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsTransferOpen(false)}
                  className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold py-2.5 rounded-xl text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={transferring}
                  className="flex-1 bg-[#0D47A1] hover:bg-blue-800 text-white font-semibold py-2.5 rounded-xl text-xs disabled:opacity-50"
                >
                  {transferring ? 'Transferring...' : 'Confirm Transfer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {successMessage && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 bg-emerald-600 text-white text-xs font-bold px-4 py-2.5 rounded-full shadow-lg flex items-center gap-2 animate-bounce">
          <CheckCircle2 className="h-4 w-4" />
          {successMessage}
        </div>
      )}
    </div>
  );
};

export default ASM;

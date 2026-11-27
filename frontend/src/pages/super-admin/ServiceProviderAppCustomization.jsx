import { useState, useEffect, useCallback } from 'react';
import Sidebar from '../../components/super-admin/Sidebar';
import Topbar from '../../components/super-admin/Topbar';
import {
  Plus, Trash2, Check, RefreshCw,
  Image, Video, Bell, Award, Upload
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { apiRequest, resolveMediaUrl } from '../../lib/apiClient';

// The five sections below are authored here and consumed by the service provider app.
// Each row keeps the shape the table markup already expects, so mapping happens
// only at the API boundary.
const toBanner = (d) => ({
  id: d.id,
  title: d.title || 'Untitled banner',
  desc: d.description || '',
  status: d.isActive ? 'Active' : 'Inactive',
  image: resolveMediaUrl(d.imageUrl),
  imageUrl: d.imageUrl,
});
const toVideo = (d) => ({
  id: d.id,
  title: d.title,
  category: d.category || 'General',
  duration: d.duration || '—',
  url: d.url || '',
  status: d.isActive ? 'Active' : 'Inactive',
});
const toAnnouncement = (d) => ({
  id: d.id,
  msg: d.message,
  date: (d.createdAt || '').slice(0, 10),
  // `scope` is the targeting axis ('all' | 'city' | 'role'); `region` carries
  // the audience label the console shows.
  scope: d.region || 'All Regions',
});
const toSkill = (d) => ({ id: d.id, name: d.name, code: d.code, group: d.group || 'General', status: d.isActive ? 'Active' : 'Inactive' });

const ServiceProviderAppCustomization = () => {
  const [searchParams] = useSearchParams();
  const activeTab = searchParams.get('tab') || 'banners';

  // Toast State
  const [toastMessage, setToastMessage] = useState('');
  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), 3000);
  };

  // Modals state
  const [showAddBannerModal, setShowAddBannerModal] = useState(false);
  const [showAddVideoModal, setShowAddVideoModal] = useState(false);
  const [showAddAnnounceModal, setShowAddAnnounceModal] = useState(false);
  const [showAddSkillModal, setShowAddSkillModal] = useState(false);

  const [banners, setBanners] = useState([]);
  const [videos, setVideos] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [skills, setSkills] = useState([]);
  const [settings, setSettings] = useState({
    offlineMode: true,
    autoAssign: true,
    gpsInterval: 60,
    payoutCycle: 'weekly'
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [newBanner, setNewBanner] = useState({ title: '', desc: '', imageUrl: '' });
  const [newVideo, setNewVideo] = useState({ title: '', category: '', duration: '', url: '' });
  const [newAnnounce, setNewAnnounce] = useState({ msg: '', scope: '', severity: 'Info' });
  const [newSkill, setNewSkill] = useState({ name: '', code: '', group: '' });
  const [uploadingBanner, setUploadingBanner] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      // The console has to show inactive rows too, so banners/videos use the
      // /admin readers rather than the publish-filtered public ones.
      const [bannerRes, videoRes, announceRes, skillRes, settingRes] = await Promise.all([
        apiRequest('/cms/banners/admin?app=service_provider', { auth: true }),
        apiRequest('/cms/videos/admin', { auth: true }),
        apiRequest('/cms/announcements', { auth: true }),
        apiRequest('/cms/skills/admin', { auth: true }),
        apiRequest('/cms/app-settings/service_provider'),
      ]);
      setBanners((bannerRes || []).map(toBanner));
      setVideos((videoRes || []).map(toVideo));
      setAnnouncements((announceRes || []).map(toAnnouncement));
      setSkills((skillRes || []).map(toSkill));
      setSettings((prev) => ({ ...prev, ...(settingRes || {}) }));
    } catch (err) {
      setLoadError(err.message || 'Failed to load service provider app content.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  // 1. BANNERS
  const handleAddBanner = async (e) => {
    e.preventDefault();
    if (!newBanner.title || !newBanner.imageUrl) return;
    try {
      const res = await apiRequest('/cms/banners', {
        method: 'POST',
        auth: true,
        body: {
          imageUrl: newBanner.imageUrl,
          title: newBanner.title,
          description: newBanner.desc || 'Service Provider Alert Announcement Banner',
          app: 'service_provider',
        },
      });
      setBanners((prev) => [...prev, toBanner(res)]);
      setNewBanner({ title: '', desc: '', imageUrl: '' });
      setShowAddBannerModal(false);
      showToast('New service provider banner published!');
    } catch (err) {
      showToast(err.message || 'Could not publish banner.');
    }
  };

  const handleBannerUpload = async (file) => {
    if (!file) return;
    setUploadingBanner(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const uploaded = await apiRequest('/uploads', { method: 'POST', auth: true, body: form });
      setNewBanner((prev) => ({ ...prev, imageUrl: uploaded.url }));
    } catch (err) {
      showToast(err.message || 'Could not upload banner image.');
    } finally {
      setUploadingBanner(false);
    }
  };

  const handleToggleBanner = async (banner) => {
    try {
      const res = await apiRequest(`/cms/banners/${banner.id}`, {
        method: 'PUT', auth: true, body: { isActive: banner.status !== 'Active' },
      });
      setBanners((prev) => prev.map((item) => item.id === banner.id ? toBanner(res) : item));
    } catch (err) {
      showToast(err.message || 'Could not update banner status.');
    }
  };

  const handleDeleteBanner = async (id) => {
    try {
      await apiRequest(`/cms/banners/${id}`, { method: 'DELETE', auth: true });
      setBanners((prev) => prev.filter((b) => b.id !== id));
      showToast('Banner removed.');
    } catch (err) {
      showToast(err.message || 'Could not remove banner.');
    }
  };

  // 2. VIDEOS
  const handleAddVideo = async (e) => {
    e.preventDefault();
    if (!newVideo.title || !newVideo.url) return;
    try {
      const res = await apiRequest('/cms/videos', {
        method: 'POST',
        auth: true,
        body: {
          title: newVideo.title,
          category: newVideo.category || 'General',
          duration: newVideo.duration || '10 mins',
          url: newVideo.url,
        },
      });
      setVideos((prev) => [...prev, toVideo(res)]);
      setNewVideo({ title: '', category: '', duration: '', url: '' });
      setShowAddVideoModal(false);
      showToast('Training video added successfully!');
    } catch (err) {
      showToast(err.message || 'Could not add video.');
    }
  };

  const handleToggleVideo = async (video) => {
    try {
      const res = await apiRequest(`/cms/videos/${video.id}`, {
        method: 'PUT', auth: true, body: { isActive: video.status !== 'Active' },
      });
      setVideos((prev) => prev.map((item) => item.id === video.id ? toVideo(res) : item));
    } catch (err) {
      showToast(err.message || 'Could not update video status.');
    }
  };

  const handleDeleteVideo = async (id) => {
    try {
      await apiRequest(`/cms/videos/${id}`, { method: 'DELETE', auth: true });
      setVideos((prev) => prev.filter((v) => v.id !== id));
      showToast('Video deleted.');
    } catch (err) {
      showToast(err.message || 'Could not delete video.');
    }
  };

  // 3. ANNOUNCEMENTS
  const handleAddAnnounce = async (e) => {
    e.preventDefault();
    if (!newAnnounce.msg) return;
    try {
      const region = newAnnounce.scope.trim();
      const res = await apiRequest('/cms/announcements', {
        method: 'POST',
        auth: true,
        // A named region narrows the broadcast to those cities; blank means
        // everyone.
        body: { message: newAnnounce.msg, severity: newAnnounce.severity, scope: region ? 'city' : 'all', region },
      });
      setAnnouncements((prev) => [toAnnouncement(res), ...prev]);
      setNewAnnounce({ msg: '', scope: '', severity: 'Info' });
      setShowAddAnnounceModal(false);
      showToast('System announcement broadcasted!');
    } catch (err) {
      showToast(err.message || 'Could not broadcast announcement.');
    }
  };

  const handleDeleteAnnounce = async (id) => {
    try {
      await apiRequest(`/cms/announcements/${id}`, { method: 'DELETE', auth: true });
      setAnnouncements((prev) => prev.filter((a) => a.id !== id));
      showToast('Announcement recalled.');
    } catch (err) {
      showToast(err.message || 'Could not recall announcement.');
    }
  };

  // 4. SKILLS
  const handleAddSkill = async (e) => {
    e.preventDefault();
    if (!newSkill.name || !newSkill.code) return;
    try {
      const res = await apiRequest('/cms/skills', {
        method: 'POST',
        auth: true,
        body: {
          name: newSkill.name,
          code: newSkill.code.toUpperCase(),
          group: newSkill.group || 'General',
        },
      });
      setSkills((prev) => [...prev, toSkill(res)]);
      setNewSkill({ name: '', code: '', group: '' });
      setShowAddSkillModal(false);
      showToast('Dynamic skill tag added!');
    } catch (err) {
      showToast(err.message || 'Could not add skill.');
    }
  };

  const handleDeleteSkill = async (id) => {
    try {
      await apiRequest(`/cms/skills/${id}`, { method: 'DELETE', auth: true });
      setSkills((prev) => prev.filter((s) => s.id !== id));
      showToast('Skill tag deleted.');
    } catch (err) {
      showToast(err.message || 'Could not delete skill.');
    }
  };

  const handleToggleSkill = async (skill) => {
    try {
      const res = await apiRequest(`/cms/skills/${skill.id}`, {
        method: 'PUT', auth: true, body: { isActive: skill.status !== 'Active' },
      });
      setSkills((prev) => prev.map((item) => item.id === skill.id ? toSkill(res) : item));
    } catch (err) {
      showToast(err.message || 'Could not update skill status.');
    }
  };

  // 5. SETTINGS — stored as flat key/value rows under the 'service provider' app.
  const handleSaveSettings = async (e) => {
    e.preventDefault();
    try {
      for (const [key, value] of Object.entries(settings)) {
        await apiRequest('/cms/app-settings/service_provider', {
          method: 'PUT',
          auth: true,
          body: { key, value },
        });
      }
      showToast('Service Provider app system settings updated.');
    } catch (err) {
      showToast(err.message || 'Could not save settings.');
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      {/* Sidebar */}
      <Sidebar />

      {/* Main Container */}
      <div className="flex-1 ml-64 min-h-screen flex flex-col">
        {/* Topbar */}
        <Topbar title="Service Provider App Customization" />

        {/* Inner Content — full width like every other admin list page
            (Orders & Dispatch, ASM Management, etc.); this used to be capped
            at max-w-5xl, which is what left most of the screen empty. */}
        <div className="p-6 flex-1 flex flex-col gap-6">
          {/* Toast message */}
          {toastMessage && (
            <div className="fixed top-20 right-8 bg-[#0D47A1] text-white font-bold py-3 px-6 rounded-xl shadow-2xl z-50 animate-bounce flex items-center gap-2 text-xs">
              <Check className="h-4.5 w-4.5" />
              <span>{toastMessage}</span>
            </div>
          )}

          {loading && (
            <div className="bg-white border border-slate-100 rounded-xl p-4 text-xs font-bold text-slate-400">
              Loading service provider app content…
            </div>
          )}
          {loadError && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-center justify-between gap-4">
              <span className="text-xs font-bold text-red-600">{loadError}</span>
              <button
                onClick={loadAll}
                className="text-[11px] font-extrabold text-red-700 bg-white border border-red-200 px-3 py-1.5 rounded-lg flex items-center gap-1.5"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Retry
              </button>
            </div>
          )}

          {/* Main Content Pane */}
          <div className="flex-1 bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-sm min-h-112.5">
            
            {/* SUBSECTION 1: BANNERS */}
            {activeTab === 'banners' && (
              <div className="flex flex-col gap-6">
                <div className="flex justify-between items-center">
                  <div>
                    <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider">Service Provider App Banners</h3>
                    <p className="text-xs text-slate-400 font-semibold mt-1">Configure dashboard banner promos and notices displayed in the service provider client.</p>
                  </div>
                  <button 
                    onClick={() => setShowAddBannerModal(true)}
                    className="bg-[#0D47A1] hover:bg-blue-800 text-white font-bold py-2.5 px-4.5 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Add Banner</span>
                  </button>
                </div>

                {banners.length === 0 && !loading ? (
                  <div className="text-center py-16 border border-dashed border-slate-200 rounded-2xl">
                    <Image size={40} className="mx-auto mb-2 text-slate-300" />
                    <p className="text-sm font-bold text-slate-600">No Banners Yet</p>
                    <p className="text-xs text-slate-400 mt-1">Add one to show a promo or notice in the service provider app.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 mt-2">
                    {banners.map((banner) => (
                      <div key={banner.id} className="border border-slate-150 rounded-2xl p-4.5 bg-white shadow-2xs hover:shadow-xs transition-all text-left flex gap-4 relative group">
                        <img
                          src={banner.image}
                          alt="banner"
                          className="w-20 h-20 rounded-xl object-cover border border-slate-100 shrink-0 bg-slate-50"
                        />
                        <div className="flex flex-col justify-between flex-1 min-w-0 pr-6">
                          <div>
                            <h4 className="text-xs font-black text-slate-800 truncate uppercase">{banner.title}</h4>
                            <p className="text-[11px] text-slate-500 font-semibold leading-relaxed mt-1">{banner.desc}</p>
                          </div>
                          <div>
                            <button
                              type="button"
                              onClick={() => handleToggleBanner(banner)}
                              className={`px-2 py-0.5 rounded-full text-[9px] border font-bold ${banner.status === 'Active' ? 'bg-green-50 text-green-600 border-green-200' : 'bg-slate-100 text-slate-500 border-slate-200'}`}
                            >{banner.status}</button>
                          </div>
                        </div>

                        <button
                          onClick={() => handleDeleteBanner(banner.id)}
                          className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 opacity-0 group-hover:opacity-100 transition-all cursor-pointer"
                          title="Remove Banner"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Create Banner Modal */}
                {showAddBannerModal && (
                  <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 p-4">
                    <div className="bg-white rounded-3xl border border-slate-100 shadow-2xl max-w-lg w-full overflow-hidden p-6 animate-in fade-in zoom-in-95 duration-150">
                      <div className="flex justify-between items-center pb-4 border-b border-slate-100">
                        <span className="text-sm font-black text-slate-800 uppercase tracking-wider">Add Banner Promo</span>
                        <button 
                          onClick={() => setShowAddBannerModal(false)}
                          className="text-slate-400 hover:text-slate-655 font-black text-lg p-1.5 cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                      
                      <form onSubmit={handleAddBanner} className="flex flex-col gap-4 text-left mt-4">
                        <div className="flex flex-col gap-1.5">
                          <label className="text-[10px] text-slate-400 font-bold uppercase">Banner Title</label>
                          <input 
                            type="text"
                            placeholder="e.g. Safety Kit Update"
                            value={newBanner.title}
                            onChange={(e) => setNewBanner({ ...newBanner, title: e.target.value })}
                            className="bg-white border border-slate-200 rounded-lg p-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-brand-blue"
                            required
                          />
                        </div>

                        <div className="flex flex-col gap-1.5">
                          <label className="text-[10px] text-slate-400 font-bold uppercase">Description Details</label>
                          <input 
                            type="text"
                            placeholder="e.g. Please wear a helmet while working at heights."
                            value={newBanner.desc}
                            onChange={(e) => setNewBanner({ ...newBanner, desc: e.target.value })}
                            className="bg-white border border-slate-200 rounded-lg p-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-brand-blue"
                          />
                        </div>

                        <div className="flex flex-col gap-1.5">
                          <label className="text-[10px] text-slate-400 font-bold uppercase">Banner Image</label>
                          <div className="flex gap-2">
                            <input
                              type="url"
                              placeholder="https://cdn.example.com/banner.webp"
                              value={newBanner.imageUrl}
                              onChange={(e) => setNewBanner({ ...newBanner, imageUrl: e.target.value })}
                              className="flex-1 bg-white border border-slate-200 rounded-lg p-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-brand-blue"
                              required
                            />
                            <label className="px-3 rounded-lg border border-slate-200 bg-slate-50 text-[#0D47A1] flex items-center gap-1.5 text-xs font-bold cursor-pointer">
                              <Upload size={14} /> {uploadingBanner ? 'Uploading…' : 'Upload'}
                              <input type="file" accept="image/*" className="hidden" disabled={uploadingBanner} onChange={(e) => handleBannerUpload(e.target.files?.[0])} />
                            </label>
                          </div>
                          {newBanner.imageUrl && <img src={resolveMediaUrl(newBanner.imageUrl)} alt="Banner preview" className="h-28 w-full object-cover rounded-xl border border-slate-200" />}
                        </div>

                        <div className="flex justify-end gap-3 mt-2 pt-4 border-t border-slate-100">
                          <button 
                            type="button"
                            onClick={() => setShowAddBannerModal(false)}
                            className="border border-slate-250 hover:bg-slate-50 text-slate-500 font-bold py-2.5 px-5 rounded-xl text-xs cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button 
                            type="submit"
                            className="bg-[#0D47A1] hover:bg-blue-800 text-white font-bold py-2.5 px-5 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer shadow-md"
                          >
                            <Plus className="h-4 w-4" />
                            <span>Publish Banner</span>
                          </button>
                        </div>
                      </form>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* SUBSECTION 2: VIDEOS */}
            {activeTab === 'training' && (
              <div className="flex flex-col gap-6">
                <div className="flex justify-between items-center">
                  <div>
                    <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider">Training & Support Videos</h3>
                    <p className="text-xs text-slate-400 font-semibold mt-1">Configure instructional training classes and video links for the service provider app.</p>
                  </div>
                  <button 
                    onClick={() => setShowAddVideoModal(true)}
                    className="bg-[#0D47A1] hover:bg-blue-800 text-white font-bold py-2.5 px-4.5 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Add Video</span>
                  </button>
                </div>

                <div className="border border-slate-150 rounded-xl overflow-hidden shadow-2xs mt-2">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-150 text-slate-500 font-bold uppercase">
                      <tr>
                        <th className="p-3">Video Title</th>
                        <th className="p-3">Category</th>
                        <th className="p-3">Duration</th>
                        <th className="p-3">Status</th>
                        <th className="p-3 text-center">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-150">
                      {videos.map((v) => (
                        <tr key={v.id} className="hover:bg-slate-50/50 font-semibold text-slate-700">
                          <td className="p-3 font-bold text-slate-800">{v.title}</td>
                          <td className="p-3 text-[#0D47A1]">{v.category}</td>
                          <td className="p-3 text-slate-500">{v.duration}</td>
                          <td className="p-3">
                            <button type="button" onClick={() => handleToggleVideo(v)} className={`px-2 py-0.5 rounded-full text-[10px] border ${v.status === 'Active' ? 'bg-green-50 text-green-600 border-green-200' : 'bg-slate-100 text-slate-500 border-slate-200'}`}>{v.status}</button>
                          </td>
                          <td className="p-3 text-center">
                            <button
                              onClick={() => handleDeleteVideo(v.id)}
                              className="text-red-500 hover:text-red-700 p-1.5 rounded-lg hover:bg-red-50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="h-4.5 w-4.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {videos.length === 0 && !loading && (
                    <div className="text-center py-16">
                      <Video size={40} className="mx-auto mb-2 text-slate-300" />
                      <p className="text-sm font-bold text-slate-600">No Training Videos Yet</p>
                      <p className="text-xs text-slate-400 mt-1">Add one to guide service providers through common repairs.</p>
                    </div>
                  )}
                </div>

                {/* Create Video Modal */}
                {showAddVideoModal && (
                  <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 p-4">
                    <div className="bg-white rounded-3xl border border-slate-100 shadow-2xl max-w-lg w-full overflow-hidden p-6 animate-in fade-in zoom-in-95 duration-150">
                      <div className="flex justify-between items-center pb-4 border-b border-slate-100">
                        <span className="text-sm font-black text-slate-800 uppercase tracking-wider">Add Training Video</span>
                        <button 
                          onClick={() => setShowAddVideoModal(false)}
                          className="text-slate-400 hover:text-slate-655 font-black text-lg p-1.5 cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                      
                      <form onSubmit={handleAddVideo} className="flex flex-col gap-4 text-left mt-4">
                        <div className="flex flex-col gap-1.5">
                          <label className="text-[10px] text-slate-400 font-bold uppercase">Video Title</label>
                          <input 
                            type="text"
                            placeholder="e.g. Compressor Replacement Guide"
                            value={newVideo.title}
                            onChange={(e) => setNewVideo({ ...newVideo, title: e.target.value })}
                            className="bg-white border border-slate-200 rounded-lg p-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-brand-blue"
                            required
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          <div className="flex flex-col gap-1.5">
                            <label className="text-[10px] text-slate-400 font-bold uppercase">Category</label>
                            <input 
                              type="text"
                              placeholder="e.g. Fridge Repair"
                              value={newVideo.category}
                              onChange={(e) => setNewVideo({ ...newVideo, category: e.target.value })}
                              className="bg-white border border-slate-200 rounded-lg p-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-brand-blue"
                            />
                          </div>

                          <div className="flex flex-col gap-1.5">
                            <label className="text-[10px] text-slate-400 font-bold uppercase">Duration</label>
                            <input 
                              type="text"
                              placeholder="e.g. 15 mins"
                              value={newVideo.duration}
                              onChange={(e) => setNewVideo({ ...newVideo, duration: e.target.value })}
                              className="bg-white border border-slate-200 rounded-lg p-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-brand-blue"
                            />
                          </div>
                        </div>

                        <div className="flex flex-col gap-1.5">
                          <label className="text-[10px] text-slate-400 font-bold uppercase">Playable Video URL</label>
                          <input
                            type="url"
                            placeholder="https://cdn.example.com/training.mp4"
                            value={newVideo.url}
                            onChange={(e) => setNewVideo({ ...newVideo, url: e.target.value })}
                            className="bg-white border border-slate-200 rounded-lg p-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-brand-blue"
                            required
                          />
                          <span className="text-[9px] text-slate-400">Use a direct browser-playable MP4/WebM URL.</span>
                        </div>

                        <div className="flex justify-end gap-3 mt-2 pt-4 border-t border-slate-100">
                          <button 
                            type="button"
                            onClick={() => setShowAddVideoModal(false)}
                            className="border border-slate-250 hover:bg-slate-50 text-slate-500 font-bold py-2.5 px-5 rounded-xl text-xs cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button 
                            type="submit"
                            className="bg-[#0D47A1] hover:bg-blue-800 text-white font-bold py-2.5 px-5 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer shadow-md"
                          >
                            <Plus className="h-4 w-4" />
                            <span>Add Video</span>
                          </button>
                        </div>
                      </form>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* SUBSECTION 3: ANNOUNCEMENTS */}
            {activeTab === 'announcements' && (
              <div className="flex flex-col gap-6">
                <div className="flex justify-between items-center">
                  <div>
                    <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider">Broadcasting Alerts</h3>
                    <p className="text-xs text-slate-400 font-semibold mt-1">Publish critical service announcements to all online service provider apps.</p>
                  </div>
                  <button 
                    onClick={() => setShowAddAnnounceModal(true)}
                    className="bg-[#0D47A1] hover:bg-blue-800 text-white font-bold py-2.5 px-4.5 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Create Alert</span>
                  </button>
                </div>

                {announcements.length === 0 && !loading ? (
                  <div className="text-center py-16 border border-dashed border-slate-200 rounded-2xl">
                    <Bell size={40} className="mx-auto mb-2 text-slate-300" />
                    <p className="text-sm font-bold text-slate-600">No Alerts Broadcast Yet</p>
                    <p className="text-xs text-slate-400 mt-1">Create one to reach every online service provider instantly.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-2">
                    {announcements.map((announce) => (
                      <div key={announce.id} className="border border-slate-150 rounded-2xl p-4.5 bg-[#FAFBFF] shadow-3xs text-left relative group">
                        <div className="flex items-center gap-2 mb-2">
                          <div className="w-5.5 h-5.5 rounded-md bg-rose-50 text-rose-500 flex items-center justify-center">
                            <Bell className="h-3.5 w-3.5 fill-current" />
                          </div>
                          <span className="text-[10px] text-slate-400 font-bold">{announce.date}</span>
                          <span className="text-[10px] font-extrabold text-[#0D47A1] bg-blue-50 px-2 py-0.5 rounded border border-blue-100">{announce.scope}</span>
                        </div>
                        <p className="text-xs font-semibold text-slate-700 leading-relaxed pr-6">{announce.msg}</p>

                        <button
                          onClick={() => handleDeleteAnnounce(announce.id)}
                          className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 opacity-0 group-hover:opacity-100 transition-all cursor-pointer"
                          title="Delete Alert"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Create Alert Modal */}
                {showAddAnnounceModal && (
                  <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 p-4">
                    <div className="bg-white rounded-3xl border border-slate-100 shadow-2xl max-w-lg w-full overflow-hidden p-6 animate-in fade-in zoom-in-95 duration-150">
                      <div className="flex justify-between items-center pb-4 border-b border-slate-100">
                        <span className="text-sm font-black text-slate-800 uppercase tracking-wider">Create Broadcast Alert</span>
                        <button 
                          onClick={() => setShowAddAnnounceModal(false)}
                          className="text-slate-400 hover:text-slate-655 font-black text-lg p-1.5 cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                      
                      <form onSubmit={handleAddAnnounce} className="flex flex-col gap-4 text-left mt-4">
                        <div className="flex flex-col gap-1.5">
                          <label className="text-[10px] text-slate-400 font-bold uppercase">Broadcast Message</label>
                          <textarea 
                            rows={3}
                            placeholder="e.g. Please sync your active jobs. Payout reconciliation is happening..."
                            value={newAnnounce.msg}
                            onChange={(e) => setNewAnnounce({ ...newAnnounce, msg: e.target.value })}
                            className="bg-white border border-slate-200 rounded-lg p-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-brand-blue resize-none"
                            required
                          />
                        </div>

                        <div className="flex flex-col gap-1.5">
                          <label className="text-[10px] text-slate-400 font-bold uppercase">Target Location / Scope</label>
                          <input 
                            type="text"
                            placeholder="e.g. Delhi-NCR, Mumbai, or All Cities"
                            value={newAnnounce.scope}
                            onChange={(e) => setNewAnnounce({ ...newAnnounce, scope: e.target.value })}
                            className="bg-white border border-slate-200 rounded-lg p-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-brand-blue"
                          />
                        </div>

                        <div className="flex flex-col gap-1.5">
                          <label className="text-[10px] text-slate-400 font-bold uppercase">Severity</label>
                          <select value={newAnnounce.severity} onChange={(e) => setNewAnnounce({ ...newAnnounce, severity: e.target.value })} className="bg-white border border-slate-200 rounded-lg p-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-brand-blue">
                            <option>Info</option>
                            <option>Warning</option>
                            <option>Critical</option>
                          </select>
                        </div>

                        <div className="flex justify-end gap-3 mt-2 pt-4 border-t border-slate-100">
                          <button 
                            type="button"
                            onClick={() => setShowAddAnnounceModal(false)}
                            className="border border-slate-250 hover:bg-slate-50 text-slate-500 font-bold py-2.5 px-5 rounded-xl text-xs cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button 
                            type="submit"
                            className="bg-[#0D47A1] hover:bg-blue-800 text-white font-bold py-2.5 px-5 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer shadow-md"
                          >
                            <Plus className="h-4 w-4" />
                            <span>Broadcast Alert</span>
                          </button>
                        </div>
                      </form>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* SUBSECTION 4: SKILLS */}
            {activeTab === 'skills' && (
              <div className="flex flex-col gap-6">
                <div className="flex justify-between items-center">
                  <div>
                    <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider">Dynamic Skills Tags</h3>
                    <p className="text-xs text-slate-400 font-semibold mt-1">Manage certification tags assigned to service providers for dynamic job allocation logic.</p>
                  </div>
                  <button 
                    onClick={() => setShowAddSkillModal(true)}
                    className="bg-[#0D47A1] hover:bg-blue-800 text-white font-bold py-2.5 px-4.5 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Add Skill</span>
                  </button>
                </div>

                <div className="border border-slate-150 rounded-xl overflow-hidden shadow-2xs mt-2">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-150 text-slate-500 font-bold uppercase">
                      <tr>
                        <th className="p-3">Skill Name</th>
                        <th className="p-3">Unique Code</th>
                        <th className="p-3">Skill Group</th>
                        <th className="p-3">Status</th>
                        <th className="p-3 text-center">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-150">
                      {skills.map((s) => (
                        <tr key={s.id} className="hover:bg-slate-50/50 font-semibold text-slate-700">
                          <td className="p-3 font-bold text-slate-800">{s.name}</td>
                          <td className="p-3 font-mono text-[#0D47A1]">{s.code}</td>
                          <td className="p-3 text-slate-500">{s.group}</td>
                          <td className="p-3">
                            <button type="button" onClick={() => handleToggleSkill(s)} className={`px-2 py-0.5 rounded-full text-[10px] border ${s.status === 'Active' ? 'bg-green-50 text-green-600 border-green-200' : 'bg-slate-100 text-slate-500 border-slate-200'}`}>{s.status}</button>
                          </td>
                          <td className="p-3 text-center">
                            <button
                              onClick={() => handleDeleteSkill(s.id)}
                              className="text-red-500 hover:text-red-700 p-1.5 rounded-lg hover:bg-red-50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="h-4.5 w-4.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {skills.length === 0 && !loading && (
                    <div className="text-center py-16">
                      <Award size={40} className="mx-auto mb-2 text-slate-300" />
                      <p className="text-sm font-bold text-slate-600">No Skill Tags Yet</p>
                      <p className="text-xs text-slate-400 mt-1">Add certification tags to drive dynamic job allocation.</p>
                    </div>
                  )}
                </div>

                {/* Create Skill Modal */}
                {showAddSkillModal && (
                  <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 p-4">
                    <div className="bg-white rounded-3xl border border-slate-100 shadow-2xl max-w-lg w-full overflow-hidden p-6 animate-in fade-in zoom-in-95 duration-150">
                      <div className="flex justify-between items-center pb-4 border-b border-slate-100">
                        <span className="text-sm font-black text-slate-800 uppercase tracking-wider">Add Certification Skill</span>
                        <button 
                          onClick={() => setShowAddSkillModal(false)}
                          className="text-slate-400 hover:text-slate-655 font-black text-lg p-1.5 cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                      
                      <form onSubmit={handleAddSkill} className="flex flex-col gap-4 text-left mt-4">
                        <div className="flex flex-col gap-1.5">
                          <label className="text-[10px] text-slate-400 font-bold uppercase">Skill Name</label>
                          <input 
                            type="text"
                            placeholder="e.g. Inverter Card Repair"
                            value={newSkill.name}
                            onChange={(e) => setNewSkill({ ...newSkill, name: e.target.value })}
                            className="bg-white border border-slate-200 rounded-lg p-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-brand-blue"
                            required
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          <div className="flex flex-col gap-1.5">
                            <label className="text-[10px] text-slate-400 font-bold uppercase">Unique Tag Code</label>
                            <input 
                              type="text"
                              placeholder="e.g. AC-INV-CARD"
                              value={newSkill.code}
                              onChange={(e) => setNewSkill({ ...newSkill, code: e.target.value })}
                              className="bg-white border border-slate-200 rounded-lg p-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-brand-blue"
                              required
                            />
                          </div>

                          <div className="flex flex-col gap-1.5">
                            <label className="text-[10px] text-slate-400 font-bold uppercase">Skill Group</label>
                            <input 
                              type="text"
                              placeholder="e.g. HVAC, Plumbing"
                              value={newSkill.group}
                              onChange={(e) => setNewSkill({ ...newSkill, group: e.target.value })}
                              className="bg-white border border-slate-200 rounded-lg p-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-brand-blue"
                            />
                          </div>
                        </div>

                        <div className="flex justify-end gap-3 mt-2 pt-4 border-t border-slate-100">
                          <button 
                            type="button"
                            onClick={() => setShowAddSkillModal(false)}
                            className="border border-slate-250 hover:bg-slate-50 text-slate-500 font-bold py-2.5 px-5 rounded-xl text-xs cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button 
                            type="submit"
                            className="bg-[#0D47A1] hover:bg-blue-800 text-white font-bold py-2.5 px-5 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer shadow-md"
                          >
                            <Plus className="h-4 w-4" />
                            <span>Create Skill</span>
                          </button>
                        </div>
                      </form>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* SUBSECTION 5: SETTINGS */}
            {activeTab === 'settings' && (
              // Capped at max-w-4xl (unlike the list-oriented tabs above,
              // which should use the full width now freed up) — a toggle row
              // or number input stretched across an ultra-wide screen just
              // looks broken, not "using the space well".
              <form onSubmit={handleSaveSettings} className="flex flex-col gap-6 text-left max-w-4xl">
                <div>
                  <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider">Service Provider Client Configuration</h3>
                  <p className="text-xs text-slate-400 font-semibold mt-1">Configure global application parameters and driver behavior settings.</p>
                </div>

                <div className="grid grid-cols-2 gap-5 mt-2">
                  <div className="border border-slate-150 rounded-2xl p-4.5 bg-[#FAFBFF] shadow-3xs flex justify-between items-center">
                    <div>
                      <span className="text-xs font-bold text-slate-800 block">Allow Offline Dashboard Cache</span>
                      <span className="text-[10px] text-slate-400 font-semibold block mt-0.5">Keep the last synced job list readable when the network drops.</span>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input 
                        type="checkbox" 
                        checked={settings.offlineMode} 
                        onChange={(e) => setSettings({ ...settings, offlineMode: e.target.checked })}
                        className="sr-only peer" 
                      />
                      <div className="w-9 h-5 bg-slate-200 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#0D47A1]"></div>
                    </label>
                  </div>

                  <div className="border border-slate-150 rounded-2xl p-4.5 bg-[#FAFBFF] shadow-3xs flex justify-between items-center">
                    <div>
                      <span className="text-xs font-bold text-slate-800 block">Auto-Assign Jobs to Partners</span>
                      <span className="text-[10px] text-slate-400 font-semibold block mt-0.5">Algorithms automatically allocate tasks to closest nearby provider.</span>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input 
                        type="checkbox" 
                        checked={settings.autoAssign} 
                        onChange={(e) => setSettings({ ...settings, autoAssign: e.target.checked })}
                        className="sr-only peer" 
                      />
                      <div className="w-9 h-5 bg-slate-200 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#0D47A1]"></div>
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-5">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] text-slate-400 font-bold uppercase">GPS Tracking Interval (Seconds)</label>
                    <div className="flex items-center gap-2">
                      <input 
                        type="number"
                        value={settings.gpsInterval}
                        onChange={(e) => setSettings({ ...settings, gpsInterval: parseInt(e.target.value, 10) })}
                        className="flex-1 bg-white border border-slate-200 rounded-lg p-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-brand-blue"
                      />
                      <span className="text-xs font-bold text-slate-500">Seconds</span>
                    </div>
                    <span className="text-[9px] text-slate-400 font-semibold block mt-0.5">Interval for location updates to be transmitted from field agent app.</span>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] text-slate-400 font-bold uppercase">Default Payout Cycle</label>
                    <select 
                      value={settings.payoutCycle}
                      onChange={(e) => setSettings({ ...settings, payoutCycle: e.target.value })}
                      className="bg-white border border-slate-200 rounded-lg p-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-brand-blue"
                    >
                      <option value="daily">Daily Settlements</option>
                      <option value="weekly">Weekly (Every Wednesday)</option>
                      <option value="bi-weekly">Bi-weekly (1st and 15th)</option>
                      <option value="monthly">Monthly Cycles</option>
                    </select>
                    <span className="text-[9px] text-slate-400 font-semibold block mt-0.5">Automated settlement cycles for partner payout calculations.</span>
                  </div>
                </div>

                <button 
                  type="submit"
                  className="bg-[#0D47A1] hover:bg-blue-800 text-white font-bold py-3.5 px-6 rounded-xl text-xs mt-2 self-start cursor-pointer shadow-md"
                >
                  Save Configuration
                </button>
              </form>
            )}

          </div>
        </div>
      </div>
    </div>
  );
};

export default ServiceProviderAppCustomization;

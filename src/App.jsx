import React, { useState, useEffect } from 'react';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY
);

const STORAGE_USER_KEY = 'hqe_contest_user_email';

export default function App() {
  const [activeEmail, setActiveEmail] = useState(() => {
    return (localStorage.getItem(STORAGE_USER_KEY) || '').trim().toLowerCase();
  });
  const [email, setEmail] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);

  const [settings, setSettings] = useState(null);
  const [photos, setPhotos] = useState([]);
  const [allVotes, setAllVotes] = useState([]);
  const [userVotes, setUserVotes] = useState([]);
  const [adminEmails, setAdminEmails] = useState([]);
  const [expandedPhotoVotes, setExpandedPhotoVotes] = useState({});

  const [teamName, setTeamName] = useState('');
  const [file, setFile] = useState(null);

  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [uploadDeadlineInput, setUploadDeadlineInput] = useState('');
  const [voteStartInput, setVoteStartInput] = useState('');
  const [voteDeadlineInput, setVoteDeadlineInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [deletingPhotoId, setDeletingPhotoId] = useState(null);

  useEffect(() => {
    if (activeEmail) {
      checkUserRole(activeEmail);
      fetchUserVotes(activeEmail);
    }
    fetchSettings();
    fetchPhotos();
  }, []);

  useEffect(() => {
    if (activeEmail) {
      fetchPhotos();
      fetchUserVotes(activeEmail);
      if (isAdmin) {
        fetchAdminEmails();
        fetchAllVotes();
      }
    }
  }, [activeEmail, isAdmin]);

  useEffect(() => {
    const channel = supabase
      .channel('team-photos-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'team_photos' },
        () => {
          fetchPhotos();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'votes' },
        () => {
          fetchAllVotes();
          if (activeEmail) fetchUserVotes(activeEmail);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [activeEmail]);

  const checkUserRole = async (userEmail) => {
    const cleaned = (userEmail || '').trim().toLowerCase();
    if (!cleaned) {
      setIsAdmin(false);
      return;
    }

    const { data, error } = await supabase
      .from('users_whitelist')
      .select('is_admin')
      .ilike('email', cleaned)
      .eq('is_admin', true)
      .maybeSingle();

    if (error) {
      console.error('Errore checkUserRole:', error);
      setIsAdmin(false);
      return;
    }

    setIsAdmin(Boolean(data?.is_admin));
  };

  const fetchSettings = async () => {
    const { data, error } = await supabase.from('contest_settings').select('*').single();
    if (!error && data) {
      setSettings(data);
      if (data.upload_deadline) {
        setUploadDeadlineInput(new Date(data.upload_deadline).toISOString().slice(0, 16));
      }
      const startVal = data.vote_start_deadline || data.upload_deadline;
      if (startVal) {
        setVoteStartInput(new Date(startVal).toISOString().slice(0, 16));
      }
      if (data.vote_deadline) {
        setVoteDeadlineInput(new Date(data.vote_deadline).toISOString().slice(0, 16));
      }
    }
  };

  const fetchPhotos = async () => {
    const { data, error } = await supabase
      .from('team_photos')
      .select('*')
      .order('id', { ascending: false });
    if (!error) setPhotos(data || []);
  };

  const fetchAllVotes = async () => {
    const { data, error } = await supabase
      .from('votes')
      .select('photo_id, voter_email');
    if (!error) setAllVotes(data || []);
  };

  const fetchUserVotes = async (voterEmail = activeEmail) => {
    if (!voterEmail) return;
    const { data, error } = await supabase
      .from('votes')
      .select('photo_id')
      .ilike('voter_email', voterEmail.trim().toLowerCase());
    if (!error) setUserVotes((data || []).map((v) => v.photo_id));
  };

  const fetchAdminEmails = async () => {
    const { data, error } = await supabase
      .from('users_whitelist')
      .select('*')
      .eq('is_admin', true)
      .order('email');
    if (error) {
      alert(`Errore caricamento mail admin: ${error.message}`);
      return;
    }
    setAdminEmails(data || []);
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setLoading(false);
      return;
    }

    localStorage.setItem(STORAGE_USER_KEY, normalizedEmail);
    setActiveEmail(normalizedEmail);
    setEmail('');

    await checkUserRole(normalizedEmail);
    await fetchUserVotes(normalizedEmail);
    setLoading(false);
  };

  const handleLogout = () => {
    localStorage.removeItem(STORAGE_USER_KEY);
    setActiveEmail('');
    setIsAdmin(false);
    setUserVotes([]);
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!file || !teamName || !activeEmail) return;

    if (settings?.upload_deadline && new Date() > new Date(settings.upload_deadline) && !isAdmin) {
      alert('Il termine per il caricamento delle foto è scaduto!');
      return;
    }

    setLoading(true);
    const fileExt = file.name.split('.').pop();
    const filePath = `${Date.now()}_${Math.random()}.${fileExt}`;

    const { error: uploadErr } = await supabase.storage.from('contest-photos').upload(filePath, file);
    if (uploadErr) {
      alert(uploadErr.message);
      setLoading(false);
      return;
    }

    const { data: { publicUrl } } = supabase.storage.from('contest-photos').getPublicUrl(filePath);

    const { error: insertErr } = await supabase.from('team_photos').insert([{
      team_name: teamName,
      photo_url: publicUrl,
      uploaded_by: activeEmail
    }]);

    if (insertErr) {
      alert(insertErr.message);
      setLoading(false);
      return;
    }

    setTeamName('');
    setFile(null);
    setLoading(false);
    fetchPhotos();
    alert('Foto caricata con successo!');
  };

  const extractStoragePath = (photoUrl) => {
    if (!photoUrl) return null;
    const marker = '/contest-photos/';
    const idx = photoUrl.indexOf(marker);
    if (idx === -1) return null;
    const rawPath = photoUrl.slice(idx + marker.length).split('?')[0];
    return decodeURIComponent(rawPath);
  };

  const handleDeletePhoto = async (photo) => {
    if (!isAdmin || !photo?.id) return;

    const confirmed = window.confirm(
      `Vuoi davvero eliminare la foto del team "${photo.team_name}"? L'azione non può essere annullata.`
    );
    if (!confirmed) return;

    setDeletingPhotoId(photo.id);

    const storagePath = extractStoragePath(photo.photo_url);
    if (storagePath) {
      const { error: storageErr } = await supabase.storage
        .from('contest-photos')
        .remove([storagePath]);
      if (storageErr) {
        console.warn('Avviso rimozione file storage:', storageErr.message);
      }
    }

    await supabase.from('votes').delete().eq('photo_id', photo.id);

    const { error: deleteErr } = await supabase
      .from('team_photos')
      .delete()
      .eq('id', photo.id);

    setDeletingPhotoId(null);

    if (deleteErr) {
      alert(`Errore eliminazione foto: ${deleteErr.message}`);
      return;
    }

    setPhotos((prev) => prev.filter((p) => p.id !== photo.id));
    await fetchAllVotes();
    if (activeEmail) await fetchUserVotes(activeEmail);
  };

  const handleVoteToggle = async (photoId) => {
    if (!activeEmail || !settings) return;
    const now = new Date();
    const voteStart = settings.vote_start_deadline
      ? new Date(settings.vote_start_deadline)
      : settings.upload_deadline
        ? new Date(settings.upload_deadline)
        : null;

    if (!voteStart || now < voteStart) {
      alert('Le votazioni non sono ancora aperte.');
      return;
    }
    if (settings.vote_deadline && now > new Date(settings.vote_deadline)) {
      alert('Le votazioni sono chiuse.');
      return;
    }

    const hasVoted = userVotes.includes(photoId);

    if (hasVoted) {
      const { error } = await supabase
        .from('votes')
        .delete()
        .match({ voter_email: activeEmail, photo_id: photoId });
      if (error) {
        alert(`Errore rimozione voto: ${error.message}`);
        return;
      }
    } else {
      if (userVotes.length >= 3) {
        alert('Puoi esprimere un massimo di 3 voti.');
        return;
      }
      const { error } = await supabase
        .from('votes')
        .insert([{ voter_email: activeEmail, photo_id: photoId }]);
      if (error) {
        alert(`Errore inserimento voto: ${error.message}`);
        return;
      }
    }
    fetchUserVotes(activeEmail);
    fetchAllVotes();
  };

  const handleAddAdminEmail = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const cleaned = newAdminEmail.trim().toLowerCase();
    if (!cleaned) return;

    const { error } = await supabase
      .from('users_whitelist')
      .upsert([{ email: cleaned, is_admin: true }], { onConflict: 'email' });

    if (error) {
      alert(`Errore aggiunta mail admin: ${error.message}`);
      return;
    }

    setNewAdminEmail('');
    await fetchAdminEmails();
    if (activeEmail === cleaned) {
      setIsAdmin(true);
    }
  };

  const handleRemoveAdminEmail = async (targetEmail) => {
    const cleanedTarget = (targetEmail || '').trim().toLowerCase();
    if (!cleanedTarget) return;

    const { data, error } = await supabase
      .from('users_whitelist')
      .delete()
      .ilike('email', cleanedTarget)
      .select();

    if (error) {
      alert(`Errore rimozione mail admin: ${error.message}`);
      return;
    }

    if (!data || data.length === 0) {
      alert('Nessuna riga eliminata: controlla i permessi (policy DELETE) su users_whitelist in Supabase.');
      return;
    }

    await fetchAdminEmails();
    if (activeEmail === cleanedTarget) {
      setIsAdmin(false);
    }
  };

  const handleSaveDeadlines = async () => {
    const payload = {
      upload_deadline: uploadDeadlineInput ? new Date(uploadDeadlineInput).toISOString() : null,
      vote_start_deadline: voteStartInput ? new Date(voteStartInput).toISOString() : null,
      vote_deadline: voteDeadlineInput ? new Date(voteDeadlineInput).toISOString() : null
    };

    const { error } = await supabase
      .from('contest_settings')
      .update(payload)
      .eq('id', 1);

    if (error) {
      alert(`Errore salvataggio scadenze: ${error.message}`);
      return;
    }
    await fetchSettings();
    alert('Scadenze aggiornate correttamente.');
  };

  const togglePhotoVotersList = (photoId) => {
    setExpandedPhotoVotes((prev) => ({
      ...prev,
      [photoId]: !prev[photoId]
    }));
  };

  const now = new Date();
  const uploadDeadline = settings?.upload_deadline ? new Date(settings.upload_deadline) : null;
  const voteStartDeadline = settings?.vote_start_deadline
    ? new Date(settings.vote_start_deadline)
    : uploadDeadline;
  const voteDeadline = settings?.vote_deadline ? new Date(settings.vote_deadline) : null;

  const isUploadPhase = Boolean(uploadDeadline && now <= uploadDeadline);
  const isVotePhase = Boolean(
    voteStartDeadline &&
    voteDeadline &&
    now >= voteStartDeadline &&
    now <= voteDeadline
  );
  const showPublicGallery = !isAdmin && isVotePhase;

  const votersByPhoto = allVotes.reduce((acc, v) => {
    if (!acc[v.photo_id]) acc[v.photo_id] = [];
    if (v.voter_email) acc[v.photo_id].push(v.voter_email);
    return acc;
  }, {});

  const leaderboard = [...photos]
    .map((photo) => {
      const voters = votersByPhoto[photo.id] || [];
      return {
        ...photo,
        voters,
        votesCount: voters.length
      };
    })
    .sort((a, b) => b.votesCount - a.votesCount || a.id - b.id);

  const getMedal = (index) => {
    if (index === 0) return '🥇';
    if (index === 1) return '🥈';
    if (index === 2) return '🥉';
    return `#${index + 1}`;
  };

  return (
    <div style={{ backgroundColor: '#0f172a', color: '#f8fafc', minHeight: '100vh', fontFamily: 'Segoe UI, sans-serif' }}>
      <header style={{ borderBottom: '1px solid #334155', padding: '20px 40px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#1e293b' }}>
        <h1 style={{ margin: 0, color: '#38bdf8', fontSize: '24px', letterSpacing: '1px' }}>
          HQE | <span style={{ color: '#ef4444' }}>CONTEST NATALIZIO</span>
        </h1>
        {activeEmail && (
          <button onClick={handleLogout} style={{ background: '#475569', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer' }}>
            Esci ({activeEmail})
          </button>
        )}
      </header>

      <main style={{ maxWidth: '1000px', margin: '0 auto', padding: '30px 20px' }}>
        {!activeEmail ? (
          <div style={{ background: '#1e293b', padding: '40px', borderRadius: '12px', textAlign: 'center', maxWidth: '450px', margin: '50px auto', border: '1px solid #334155' }}>
            <h2 style={{ marginTop: 0, color: '#38bdf8' }}>CONTEST NATALIZIO HQE</h2>
            <p style={{ color: '#94a3b8', fontSize: '14px' }}>Inserisci la tua email per accedere all'app.</p>
            <form onSubmit={handleLogin} style={{ marginTop: '20px' }}>
              <input
                type="email"
                placeholder="nome.cognome@hqe.it"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                style={{ width: '100%', padding: '12px', borderRadius: '6px', border: '1px solid #475569', background: '#0f172a', color: '#fff', marginBottom: '15px', boxSizing: 'border-box' }}
              />
              <button type="submit" disabled={loading} style={{ width: '100%', padding: '12px', background: '#0284c7', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>
                Entra
              </button>
            </form>
          </div>
        ) : (
          <>
            <div style={{ background: '#1e293b', borderLeft: '4px solid #0284c7', padding: '15px 20px', borderRadius: '6px', marginBottom: '30px' }}>
              <h3 style={{ margin: '0 0 10px 0', color: '#38bdf8' }}>Stato delle Fasi</h3>
              <p style={{ margin: '4px 0' }}>📸 <strong>Fine Caricamento Foto:</strong> {uploadDeadline ? uploadDeadline.toLocaleString() : '...'}</p>
              <p style={{ margin: '4px 0' }}>🗳️ <strong>Inizio Votazione:</strong> {voteStartDeadline ? voteStartDeadline.toLocaleString() : '...'}</p>
              <p style={{ margin: '4px 0' }}>🏁 <strong>Fine Votazione:</strong> {voteDeadline ? voteDeadline.toLocaleString() : '...'}</p>
              <p style={{ marginTop: '10px', fontWeight: 'bold', color: isUploadPhase ? '#34d399' : isVotePhase ? '#f59e0b' : '#ef4444' }}>
                Fase Attuale: {isUploadPhase ? 'Caricamento Foto in corso' : isVotePhase ? 'Votazione Aperta' : 'In attesa / Contest Concluso'}
              </p>
            </div>

            {(isUploadPhase || isAdmin) && (
              <section style={{ background: '#1e293b', padding: '25px', borderRadius: '10px', marginBottom: '30px', border: '1px solid #334155' }}>
                <h3 style={{ marginTop: 0, color: '#38bdf8' }}>Carica la foto del tuo TEAM</h3>
                <form onSubmit={handleUpload}>
                  <div style={{ marginBottom: '15px' }}>
                    <label style={{ display: 'block', marginBottom: '5px' }}>Nome del Team:</label>
                    <input
                      type="text"
                      value={teamName}
                      onChange={(e) => setTeamName(e.target.value)}
                      required
                      style={{ width: '100%', padding: '10px', borderRadius: '6px', border: '1px solid #475569', background: '#0f172a', color: '#fff', boxSizing: 'border-box' }}
                    />
                  </div>
                  <div style={{ marginBottom: '15px' }}>
                    <label style={{ display: 'block', marginBottom: '5px' }}>Seleziona Immagine:</label>
                    <input type="file" accept="image/*" onChange={(e) => setFile(e.target.files[0])} required />
                  </div>
                  <button type="submit" disabled={loading} style={{ background: '#10b981', color: '#fff', padding: '10px 20px', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>
                    Carica Foto
                  </button>
                </form>
              </section>
            )}

            {!isAdmin && (
              <section>
                <h3>Galleria Foto Team</h3>
                {!showPublicGallery ? (
                  <div style={{ background: '#1e293b', padding: '24px', borderRadius: '8px', border: '1px solid #334155', color: '#94a3b8' }}>
                    🔒 La galleria e le votazioni saranno visibili dall'inizio della fase di votazione
                    {voteStartDeadline ? ` (${voteStartDeadline.toLocaleString()})` : ''}.
                  </div>
                ) : (
                  <>
                    <p style={{ color: '#94a3b8' }}>
                      Hai espresso <strong>{userVotes.length}</strong> voti (massimo 3 preferenze).
                    </p>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '20px', marginTop: '20px' }}>
                      {photos.map((photo) => {
                        const isVoted = userVotes.includes(photo.id);
                        return (
                          <div key={photo.id} style={{ background: '#1e293b', borderRadius: '8px', overflow: 'hidden', border: isVoted ? '2px solid #38bdf8' : '1px solid #334155' }}>
                            <img src={photo.photo_url} alt={photo.team_name} style={{ width: '100%', height: '200px', objectFit: 'cover' }} />
                            <div style={{ padding: '15px' }}>
                              <h4 style={{ margin: '0 0 10px 0' }}>{photo.team_name}</h4>
                              <button
                                type="button"
                                onClick={() => handleVoteToggle(photo.id)}
                                style={{
                                  width: '100%',
                                  padding: '10px',
                                  border: 'none',
                                  borderRadius: '6px',
                                  cursor: 'pointer',
                                  background: isVoted ? '#ef4444' : '#0284c7',
                                  color: '#fff',
                                  fontWeight: 'bold'
                                }}
                              >
                                {isVoted ? 'Rimuovi Voto ✕' : 'Vota Foto ★'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </section>
            )}

            {isAdmin && (
              <section style={{ marginTop: '50px', borderTop: '2px solid #334155', paddingTop: '30px' }}>
                <h2 style={{ color: '#f59e0b' }}>🛠️ Pannello Amministrazione</h2>

                <div style={{ background: '#1e293b', padding: '20px', borderRadius: '8px', marginBottom: '25px', border: '1px solid #334155' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                    <h3 style={{ margin: 0, color: '#f59e0b' }}>🏆 Podio e Classifica Voti ({allVotes.length} voti totali)</h3>
                    <button
                      type="button"
                      onClick={() => {
                        fetchPhotos();
                        fetchAllVotes();
                      }}
                      style={{ background: '#334155', color: '#fff', border: '1px solid #64748b', padding: '6px 12px', borderRadius: '4px', cursor: 'pointer', fontSize: '13px' }}
                    >
                      Aggiorna classifica
                    </button>
                  </div>
                  {leaderboard.length === 0 ? (
                    <p style={{ color: '#94a3b8', marginTop: '12px' }}>Nessuna foto o voto registrato al momento.</p>
                  ) : (
                    <div style={{ display: 'grid', gap: '10px', marginTop: '15px' }}>
                      {leaderboard.map((item, idx) => {
                        const isExpanded = Boolean(expandedPhotoVotes[item.id]);
                        return (
                          <div
                            key={item.id}
                            style={{
                              background: '#0f172a',
                              padding: '10px 14px',
                              borderRadius: '6px',
                              border: idx < 3 ? '1px solid #f59e0b' : '1px solid #334155'
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: '12px'
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                <strong style={{ fontSize: '18px', minWidth: '32px' }}>{getMedal(idx)}</strong>
                                <img
                                  src={item.photo_url}
                                  alt={item.team_name}
                                  style={{ width: '52px', height: '52px', objectFit: 'cover', borderRadius: '4px' }}
                                />
                                <div>
                                  <div style={{ fontWeight: 'bold' }}>{item.team_name}</div>
                                  <div style={{ fontSize: '12px', color: '#94a3b8' }}>
                                    Caricata da: {item.uploaded_by || 'N/D'}
                                  </div>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => togglePhotoVotersList(item.id)}
                                title="Mostra o nascondi chi ha votato"
                                style={{
                                  background: isExpanded ? '#0284c7' : '#1e293b',
                                  color: isExpanded ? '#fff' : '#38bdf8',
                                  border: '1px solid #38bdf8',
                                  borderRadius: '999px',
                                  padding: '5px 12px',
                                  fontWeight: 'bold',
                                  fontSize: '14px',
                                  whiteSpace: 'nowrap',
                                  cursor: 'pointer'
                                }}
                              >
                                {item.votesCount} {item.votesCount === 1 ? 'voto' : 'voti'} {isExpanded ? '▲' : '▼'}
                              </button>
                            </div>

                            {isExpanded && (
                              <div
                                style={{
                                  marginTop: '10px',
                                  paddingTop: '10px',
                                  borderTop: '1px solid #1e293b',
                                  fontSize: '13px',
                                  color: '#cbd5e1'
                                }}
                              >
                                {item.voters.length === 0 ? (
                                  <span style={{ color: '#94a3b8' }}>Nessun voto espresso per questa foto.</span>
                                ) : (
                                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                                    {item.voters.map((voter, vIdx) => (
                                      <span
                                        key={`${item.id}-${voter}-${vIdx}`}
                                        style={{
                                          background: '#1e293b',
                                          border: '1px solid #334155',
                                          padding: '3px 9px',
                                          borderRadius: '4px',
                                          fontSize: '12px'
                                        }}
                                      >
                                        {voter}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div style={{ background: '#1e293b', padding: '20px', borderRadius: '8px', marginBottom: '25px', border: '1px solid #334155' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                    <h3 style={{ margin: 0, color: '#38bdf8' }}>🖼️ Galleria Admin Live ({photos.length} foto)</h3>
                    <button
                      type="button"
                      onClick={fetchPhotos}
                      style={{ background: '#334155', color: '#fff', border: '1px solid #64748b', padding: '6px 12px', borderRadius: '4px', cursor: 'pointer', fontSize: '13px' }}
                    >
                      Aggiorna ora
                    </button>
                  </div>
                  <p style={{ color: '#94a3b8', fontSize: '13px', marginTop: '8px' }}>
                    Sempre visibile fin da subito e aggiornata in tempo reale all'arrivo di nuove foto.
                  </p>
                  {photos.length === 0 ? (
                    <p style={{ color: '#94a3b8' }}>Nessuna foto caricata al momento.</p>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '16px', marginTop: '15px' }}>
                      {photos.map((photo) => {
                        const isDeleting = deletingPhotoId === photo.id;
                        return (
                          <div key={photo.id} style={{ background: '#0f172a', borderRadius: '8px', overflow: 'hidden', border: '1px solid #334155', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                            <div>
                              <img src={photo.photo_url} alt={photo.team_name} style={{ width: '100%', height: '170px', objectFit: 'cover' }} />
                              <div style={{ padding: '12px' }}>
                                <h4 style={{ margin: '0 0 6px 0' }}>{photo.team_name}</h4>
                                <p style={{ margin: 0, fontSize: '12px', color: '#94a3b8', wordBreak: 'break-all' }}>
                                  Caricata da: {photo.uploaded_by || 'N/D'}
                                </p>
                              </div>
                            </div>
                            <div style={{ padding: '0 12px 12px 12px' }}>
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => handleDeletePhoto(photo)}
                                style={{
                                  width: '100%',
                                  padding: '8px 10px',
                                  background: isDeleting ? '#7f1d1d' : '#ef4444',
                                  color: '#fff',
                                  border: 'none',
                                  borderRadius: '5px',
                                  cursor: isDeleting ? 'not-allowed' : 'pointer',
                                  fontWeight: 'bold',
                                  fontSize: '13px'
                                }}
                              >
                                {isDeleting ? 'Eliminazione...' : 'Elimina Foto 🗑️'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div style={{ background: '#1e293b', padding: '20px', borderRadius: '8px', marginBottom: '20px', border: '1px solid #334155' }}>
                  <h3>Imposta Scadenze Fasi</h3>
                  <div style={{ marginBottom: '10px' }}>
                    <label style={{ display: 'block', marginBottom: '4px' }}>Fine Caricamento Foto:</label>
                    <input
                      type="datetime-local"
                      value={uploadDeadlineInput}
                      onChange={(e) => setUploadDeadlineInput(e.target.value)}
                      style={{ padding: '8px', borderRadius: '4px', border: '1px solid #475569', background: '#0f172a', color: '#fff' }}
                    />
                  </div>
                  <div style={{ marginBottom: '10px' }}>
                    <label style={{ display: 'block', marginBottom: '4px' }}>Inizio Votazione:</label>
                    <input
                      type="datetime-local"
                      value={voteStartInput}
                      onChange={(e) => setVoteStartInput(e.target.value)}
                      style={{ padding: '8px', borderRadius: '4px', border: '1px solid #475569', background: '#0f172a', color: '#fff' }}
                    />
                  </div>
                  <div style={{ marginBottom: '15px' }}>
                    <label style={{ display: 'block', marginBottom: '4px' }}>Fine Votazione:</label>
                    <input
                      type="datetime-local"
                      value={voteDeadlineInput}
                      onChange={(e) => setVoteDeadlineInput(e.target.value)}
                      style={{ padding: '8px', borderRadius: '4px', border: '1px solid #475569', background: '#0f172a', color: '#fff' }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleSaveDeadlines}
                    style={{ background: '#f59e0b', color: '#0f172a', padding: '8px 16px', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
                  >
                    Salva Scadenze
                  </button>
                </div>

                <div style={{ background: '#1e293b', padding: '20px', borderRadius: '8px', border: '1px solid #334155' }}>
                  <h3>Gestione Email Admin</h3>
                  <form onSubmit={handleAddAdminEmail} style={{ display: 'flex', gap: '10px', marginBottom: '15px' }}>
                    <input
                      type="email"
                      placeholder="nuova.admin@hqe.it"
                      value={newAdminEmail}
                      onChange={(e) => setNewAdminEmail(e.target.value)}
                      style={{ padding: '8px', borderRadius: '4px', flex: 1, border: '1px solid #475569', background: '#0f172a', color: '#fff' }}
                    />
                    <button
                      type="submit"
                      style={{ background: '#10b981', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: '4px', fontWeight: 'bold', cursor: 'pointer' }}
                    >
                      Aggiungi Admin
                    </button>
                  </form>
                  <ul style={{ maxHeight: '200px', overflowY: 'auto', background: '#0f172a', padding: '10px 15px', borderRadius: '4px', listStyle: 'none' }}>
                    {adminEmails.map((u) => (
                      <li key={u.email} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid #1e293b' }}>
                        <span>{u.email} 👑 (Admin)</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveAdminEmail(u.email)}
                          style={{ background: '#ef4444', color: '#fff', border: 'none', padding: '2px 8px', borderRadius: '3px', cursor: 'pointer' }}
                        >
                          Rimuovi
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}

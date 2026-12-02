import React, { useState, useEffect } from 'react';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY
);

const STORAGE_USER_KEY = 'hqe_contest_user_email';
const STORAGE_ADMIN_UNLOCKED_KEY = 'hqe_contest_admin_unlocked';

export default function App() {
  const [activeEmail, setActiveEmail] = useState(() => {
    return (localStorage.getItem(STORAGE_USER_KEY) || '').trim().toLowerCase();
  });
  const [emailInput, setEmailInput] = useState('');

  const [isAdminEmail, setIsAdminEmail] = useState(false);
  const [adminUnlocked, setAdminUnlocked] = useState(() => {
    return localStorage.getItem(STORAGE_ADMIN_UNLOCKED_KEY) === 'true';
  });
  const [adminPasswordInput, setAdminPasswordInput] = useState('');

  const [settings, setSettings] = useState(null);
  const [photos, setPhotos] = useState([]);
  const [userVotes, setUserVotes] = useState([]);
  const [whitelist, setWhitelist] = useState([]);

  const [teamName, setTeamName] = useState('');
  const [file, setFile] = useState(null);

  const [newEmail, setNewEmail] = useState('');
  const [uploadDeadlineInput, setUploadDeadlineInput] = useState('');
  const [voteDeadlineInput, setVoteDeadlineInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [whitelistLoading, setWhitelistLoading] = useState(false);

  const fetchSettings = async () => {
    const { data, error } = await supabase.from('contest_settings').select('*').single();
    if (error) {
      console.error('Errore fetchSettings:', error);
      return;
    }
    if (data) {
      setSettings(data);
      setUploadDeadlineInput(new Date(data.upload_deadline).toISOString().slice(0, 16));
      setVoteDeadlineInput(new Date(data.vote_deadline).toISOString().slice(0, 16));
    }
  };

  const fetchPhotos = async () => {
    const { data, error } = await supabase
      .from('team_photos')
      .select('*')
      .order('id', { ascending: false });

    if (error) {
      console.error('Errore fetchPhotos:', error);
      return;
    }
    setPhotos(data || []);
  };

  const fetchUserVotes = async (targetEmail = activeEmail) => {
    const cleaned = (targetEmail || '').trim().toLowerCase();
    if (!cleaned) {
      setUserVotes([]);
      return;
    }

    const { data, error } = await supabase
      .from('votes')
      .select('photo_id')
      .eq('voter_email', cleaned);

    if (error) {
      console.error('Errore fetchUserVotes:', error);
      return;
    }
    setUserVotes((data || []).map((v) => v.photo_id));
  };

  const fetchWhitelist = async () => {
    setWhitelistLoading(true);
    const { data, error } = await supabase
      .from('users_whitelist')
      .select('*')
      .order('email');

    setWhitelistLoading(false);
    if (error) {
      console.error('Errore fetchWhitelist:', error);
      alert(`Errore caricamento whitelist: ${error.message}`);
      return;
    }
    setWhitelist(data || []);
  };

  useEffect(() => {
    fetchSettings();
    fetchPhotos();

    if (activeEmail) {
      supabase
        .from('users_whitelist')
        .select('email, is_admin')
        .eq('email', activeEmail)
        .single()
        .then(async ({ data, error }) => {
          if (error || !data) {
            localStorage.removeItem(STORAGE_USER_KEY);
            localStorage.removeItem(STORAGE_ADMIN_UNLOCKED_KEY);
            setActiveEmail('');
            setIsAdminEmail(false);
            setAdminUnlocked(false);
            return;
          }

          const adminFlag = Boolean(data.is_admin);
          setIsAdminEmail(adminFlag);
          if (!adminFlag) {
            localStorage.removeItem(STORAGE_ADMIN_UNLOCKED_KEY);
            setAdminUnlocked(false);
          }

          await fetchUserVotes(activeEmail);
          if (adminFlag && localStorage.getItem(STORAGE_ADMIN_UNLOCKED_KEY) === 'true') {
            await fetchWhitelist();
          }
        });
    }
  }, []);

  useEffect(() => {
    if (activeEmail && isAdminEmail && adminUnlocked) {
      fetchWhitelist();
    }
  }, [activeEmail, isAdminEmail, adminUnlocked]);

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
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);

    const normalizedEmail = emailInput.trim().toLowerCase();
    if (!normalizedEmail) {
      setLoading(false);
      return;
    }

    const { data: allowed, error: checkErr } = await supabase
      .from('users_whitelist')
      .select('email, is_admin')
      .eq('email', normalizedEmail)
      .single();

    if (checkErr || !allowed) {
      alert('Email non presente tra le utenze autorizzate.');
      setLoading(false);
      return;
    }

    const adminFlag = Boolean(allowed.is_admin);
    localStorage.setItem(STORAGE_USER_KEY, normalizedEmail);
    localStorage.removeItem(STORAGE_ADMIN_UNLOCKED_KEY);

    setActiveEmail(normalizedEmail);
    setIsAdminEmail(adminFlag);
    setAdminUnlocked(false);
    setAdminPasswordInput('');
    setEmailInput('');

    await fetchUserVotes(normalizedEmail);
    setLoading(false);
  };

  const handleUnlockAdmin = async (e) => {
    e.preventDefault();
    if (!activeEmail || !isAdminEmail) return;

    if (!adminPasswordInput) {
      alert('Inserisci la password admin.');
      return;
    }

    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({
      email: activeEmail,
      password: adminPasswordInput
    });

    setLoading(false);

    if (error) {
      alert(`Password non valida: ${error.message}`);
      return;
    }

    localStorage.setItem(STORAGE_ADMIN_UNLOCKED_KEY, 'true');
    setAdminUnlocked(true);
    setAdminPasswordInput('');
    await fetchWhitelist();
  };

  const handleLogout = async () => {
    if (adminUnlocked) {
      await supabase.auth.signOut().catch(() => {});
    }
    localStorage.removeItem(STORAGE_USER_KEY);
    localStorage.removeItem(STORAGE_ADMIN_UNLOCKED_KEY);
    setActiveEmail('');
    setIsAdminEmail(false);
    setAdminUnlocked(false);
    setAdminPasswordInput('');
    setUserVotes([]);
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!file || !teamName.trim() || !activeEmail) return;

    if (settings && new Date() > new Date(settings.upload_deadline) && !adminUnlocked) {
      alert('Il termine per il caricamento delle foto è scaduto!');
      return;
    }

    setLoading(true);
    const fileExt = file.name.split('.').pop();
    const filePath = `${Date.now()}_${Math.random().toString(36).slice(2)}.${fileExt}`;

    const { error: uploadErr } = await supabase.storage
      .from('contest-photos')
      .upload(filePath, file);

    if (uploadErr) {
      alert(uploadErr.message);
      setLoading(false);
      return;
    }

    const { data: { publicUrl } } = supabase.storage
      .from('contest-photos')
      .getPublicUrl(filePath);

    const { error: insertErr } = await supabase.from('team_photos').insert([
      {
        team_name: teamName.trim(),
        photo_url: publicUrl,
        uploaded_by: activeEmail
      }
    ]);

    if (insertErr) {
      alert(insertErr.message);
      setLoading(false);
      return;
    }

    setTeamName('');
    setFile(null);
    setLoading(false);
    await fetchPhotos();
    alert('Foto caricata con successo!');
  };

  const handleVoteToggle = async (photoId) => {
    if (!activeEmail) return;

    const now = new Date();
    if (!settings || now <= new Date(settings.upload_deadline)) {
      alert('Le votazioni non sono ancora aperte.');
      return;
    }
    if (now > new Date(settings.vote_deadline)) {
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
      if (userVotes.length >= 4) {
        alert('Puoi esprimere un massimo di 4 voti.');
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

    await fetchUserVotes(activeEmail);
  };

  const handleAddWhitelist = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const cleanedEmail = newEmail.trim().toLowerCase();
    if (!cleanedEmail) return;

    setWhitelistLoading(true);
    const { error } = await supabase
      .from('users_whitelist')
      .insert([{ email: cleanedEmail, is_admin: false }]);

    setWhitelistLoading(false);

    if (error) {
      console.error('Errore aggiunta email whitelist:', error);
      alert(`Impossibile aggiungere l'email: ${error.message}`);
      return;
    }

    setNewEmail('');
    await fetchWhitelist();
  };

  const handleRemoveWhitelist = async (targetEmail) => {
    const cleanedTarget = targetEmail.trim().toLowerCase();
    setWhitelistLoading(true);

    const { error } = await supabase
      .from('users_whitelist')
      .delete()
      .eq('email', cleanedTarget);

    setWhitelistLoading(false);

    if (error) {
      console.error('Errore rimozione email whitelist:', error);
      alert(`Impossibile rimuovere l'email: ${error.message}`);
      return;
    }

    await fetchWhitelist();
  };

  const handleSaveDeadlines = async () => {
    const { error } = await supabase
      .from('contest_settings')
      .update({
        upload_deadline: new Date(uploadDeadlineInput).toISOString(),
        vote_deadline: new Date(voteDeadlineInput).toISOString()
      })
      .eq('id', 1);

    if (error) {
      alert(`Errore salvataggio scadenze: ${error.message}`);
      return;
    }

    await fetchSettings();
    alert('Scadenze aggiornate correttamente.');
  };

  const now = new Date();
  const uploadDeadline = settings?.upload_deadline ? new Date(settings.upload_deadline) : null;
  const voteDeadline = settings?.vote_deadline ? new Date(settings.vote_deadline) : null;

  const isUploadPhase = Boolean(uploadDeadline && now <= uploadDeadline);
  const isVotePhase = Boolean(
    uploadDeadline &&
    voteDeadline &&
    now > uploadDeadline &&
    now <= voteDeadline
  );

  const showPublicGallery = !adminUnlocked && isVotePhase;

  return (
    <div style={{ backgroundColor: '#0f172a', color: '#f8fafc', minHeight: '100vh', fontFamily: 'Segoe UI, sans-serif' }}>
      <header style={{ borderBottom: '1px solid #334155', padding: '20px 40px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#1e293b', flexWrap: 'wrap', gap: '12px' }}>
        <h1 style={{ margin: 0, color: '#38bdf8', fontSize: '24px', letterSpacing: '1px' }}>
          HQE | <span style={{ color: '#ef4444' }}>CONTEST NATALIZIO</span>
        </h1>
        {activeEmail && (
          <button
            type="button"
            onClick={handleLogout}
            style={{ background: '#475569', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer' }}
          >
            Esci ({activeEmail})
          </button>
        )}
      </header>

      <main style={{ maxWidth: '1000px', margin: '0 auto', padding: '30px 20px' }}>
        {!activeEmail ? (
          <div style={{ background: '#1e293b', padding: '40px', borderRadius: '12px', textAlign: 'center', maxWidth: '450px', margin: '50px auto', border: '1px solid #334155' }}>
            <h2 style={{ marginTop: 0, color: '#38bdf8' }}>CONTEST NATALIZIO HQE</h2>
            <p style={{ color: '#94a3b8', fontSize: '14px' }}>Inserisci la tua email aziendale per accedere all'app.</p>
            <form onSubmit={handleLogin} style={{ marginTop: '20px' }}>
              <input
                type="email"
                placeholder="nome.cognome@hqe.it"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                required
                style={{ width: '100%', padding: '12px', borderRadius: '6px', border: '1px solid #475569', background: '#0f172a', color: '#fff', marginBottom: '15px', boxSizing: 'border-box' }}
              />
              <button
                type="submit"
                disabled={loading}
                style={{ width: '100%', padding: '12px', background: '#0284c7', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}
              >
                Entra
              </button>
            </form>
          </div>
        ) : (
          <>
            <div style={{ background: '#1e293b', borderLeft: '4px solid #0284c7', padding: '15px 20px', borderRadius: '6px', marginBottom: '30px' }}>
              <h3 style={{ margin: '0 0 10px 0', color: '#38bdf8' }}>Stato delle Fasi</h3>
              <p style={{ margin: '4px 0' }}>📸 <strong>Fine Caricamento Foto:</strong> {uploadDeadline ? uploadDeadline.toLocaleString() : '...'}</p>
              <p style={{ margin: '4px 0' }}>🗳️ <strong>Inizio e Fine Votazione:</strong> {uploadDeadline && voteDeadline ? `${uploadDeadline.toLocaleString()} → ${voteDeadline.toLocaleString()}` : '...'}</p>
              <p style={{ marginTop: '10px', fontWeight: 'bold', color: isUploadPhase ? '#34d399' : isVotePhase ? '#f59e0b' : '#ef4444' }}>
                Fase Attuale: {isUploadPhase ? 'Caricamento Foto in corso' : isVotePhase ? 'Votazione Aperta' : 'Contest Concluso'}
              </p>
            </div>

            {(isUploadPhase || adminUnlocked) && (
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
                  <button
                    type="submit"
                    disabled={loading}
                    style={{ background: '#10b981', color: '#fff', padding: '10px 20px', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}
                  >
                    Carica Foto
                  </button>
                </form>
              </section>
            )}

            {!adminUnlocked && (
              <section style={{ marginBottom: '40px' }}>
                <h3>Galleria Foto Team e Votazioni</h3>
                {!showPublicGallery ? (
                  <div style={{ background: '#1e293b', padding: '24px', borderRadius: '8px', border: '1px solid #334155', color: '#94a3b8' }}>
                    🔒 La galleria e le votazioni sono attualmente bloccate. Saranno disponibili all'apertura della fase di votazione
                    {uploadDeadline ? ` (${uploadDeadline.toLocaleString()})` : ''}.
                  </div>
                ) : (
                  <>
                    <p style={{ color: '#94a3b8' }}>
                      Hai espresso <strong>{userVotes.length}</strong> voti (massimo 4 preferenze).
                    </p>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '20px', marginTop: '20px' }}>
                      {photos.map((photo) => {
                        const isVoted = userVotes.includes(photo.id);
                        return (
                          <div
                            key={photo.id}
                            style={{
                              background: '#1e293b',
                              borderRadius: '8px',
                              overflow: 'hidden',
                              border: isVoted ? '2px solid #38bdf8' : '1px solid #334155'
                            }}
                          >
                            <img
                              src={photo.photo_url}
                              alt={photo.team_name}
                              style={{ width: '100%', height: '200px', objectFit: 'cover' }}
                            />
                            <div style={{ padding: '15px' }}>
                              <h4 style={{ margin: '0 0 10px 0' }}>{photo.team_name}</h4>
                              <button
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

            {isAdminEmail && (
              <section style={{ marginTop: '50px', borderTop: '2px solid #334155', paddingTop: '30px' }}>
                <h2 style={{ color: '#f59e0b' }}>🛠️ Sezione Amministrazione</h2>

                {!adminUnlocked ? (
                  <div style={{ background: '#1e293b', padding: '20px', borderRadius: '8px', border: '1px solid #f59e0b', maxWidth: '460px' }}>
                    <h3 style={{ marginTop: 0, color: '#f59e0b' }}>Sezione Admin Bloccata</h3>
                    <p style={{ color: '#94a3b8', fontSize: '13px' }}>
                      Inserisci la password per sbloccare la sezione amministratore per <strong>{activeEmail}</strong>.
                    </p>
                    <form onSubmit={handleUnlockAdmin} style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                      <input
                        type="password"
                        placeholder="Password admin"
                        value={adminPasswordInput}
                        onChange={(e) => setAdminPasswordInput(e.target.value)}
                        required
                        style={{ padding: '10px', borderRadius: '6px', border: '1px solid #475569', background: '#0f172a', color: '#fff', flex: 1, minWidth: '180px' }}
                      />
                      <button
                        type="submit"
                        disabled={loading}
                        style={{ background: '#f59e0b', color: '#0f172a', border: 'none', padding: '10px 18px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}
                      >
                        Sblocca
                      </button>
                    </form>
                  </div>
                ) : (
                  <>
                    <div style={{ background: '#1e293b', padding: '20px', borderRadius: '8px', marginBottom: '25px', border: '1px solid #334155' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                        <h3 style={{ margin: 0, color: '#38bdf8' }}>🖼️ Galleria Admin (Live - {photos.length} foto)</h3>
                        <button
                          type="button"
                          onClick={fetchPhotos}
                          style={{ background: '#334155', color: '#fff', border: '1px solid #64748b', padding: '6px 12px', borderRadius: '4px', cursor: 'pointer', fontSize: '13px' }}
                        >
                          Aggiorna ora
                        </button>
                      </div>
                      <p style={{ color: '#94a3b8', fontSize: '13px', marginTop: '8px' }}>
                        Visibile fin da subito anche prima dell'apertura delle votazioni. Si aggiorna automaticamente ogni volta che viene caricata una nuova foto.
                      </p>

                      {photos.length === 0 ? (
                        <p style={{ color: '#94a3b8' }}>Nessuna foto caricata al momento.</p>
                      ) : (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '16px', marginTop: '15px' }}>
                          {photos.map((photo) => (
                            <div
                              key={photo.id}
                              style={{ background: '#0f172a', borderRadius: '8px', overflow: 'hidden', border: '1px solid #334155' }}
                            >
                              <img
                                src={photo.photo_url}
                                alt={photo.team_name}
                                style={{ width: '100%', height: '170px', objectFit: 'cover' }}
                              />
                              <div style={{ padding: '12px' }}>
                                <h4 style={{ margin: '0 0 6px 0' }}>{photo.team_name}</h4>
                                <p style={{ margin: 0, fontSize: '12px', color: '#94a3b8', wordBreak: 'break-all' }}>
                                  Caricata da: {photo.uploaded_by || 'N/D'}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div style={{ background: '#1e293b', padding: '20px', borderRadius: '8px', marginBottom: '20px', border: '1px solid #334155' }}>
                      <h3>Imposta Scadenze Fasi</h3>
                      <div style={{ marginBottom: '10px' }}>
                        <label style={{ display: 'block', marginBottom: '4px' }}>Fine Caricamento Foto (Inizio Votazione):</label>
                        <input
                          type="datetime-local"
                          value={uploadDeadlineInput}
                          onChange={(e) => setUploadDeadlineInput(e.target.value)}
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
                      <h3>Gestione Email Abilitate (Whitelist)</h3>
                      <form onSubmit={handleAddWhitelist} style={{ display: 'flex', gap: '10px', marginBottom: '15px' }}>
                        <input
                          type="email"
                          placeholder="nuova.email@hqe.it"
                          value={newEmail}
                          onChange={(e) => setNewEmail(e.target.value)}
                          style={{ padding: '8px', borderRadius: '4px', flex: 1, border: '1px solid #475569', background: '#0f172a', color: '#fff' }}
                        />
                        <button
                          type="submit"
                          disabled={whitelistLoading}
                          style={{ background: '#10b981', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: '4px', fontWeight: 'bold', cursor: 'pointer' }}
                        >
                          Aggiungi Email
                        </button>
                      </form>
                      <ul style={{ maxHeight: '200px', overflowY: 'auto', background: '#0f172a', padding: '10px 15px', borderRadius: '4px', listStyle: 'none' }}>
                        {whitelist.map((u) => (
                          <li key={u.email} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid #1e293b' }}>
                            <span>{u.email} {u.is_admin ? '👑 (Admin)' : ''}</span>
                            {!u.is_admin && (
                              <button
                                type="button"
                                disabled={whitelistLoading}
                                onClick={() => handleRemoveWhitelist(u.email)}
                                style={{ background: '#ef4444', color: '#fff', border: 'none', padding: '4px 10px', borderRadius: '3px', cursor: 'pointer' }}
                              >
                                Rimuovi
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </>
                )}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}

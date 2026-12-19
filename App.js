import 'react-native-url-polyfill/auto';
import React, { useEffect, useState, useCallback } from 'react';
import {
  SafeAreaView, View, Text, TextInput, TouchableOpacity, FlatList,
  StyleSheet, Alert, StatusBar, ActivityIndicator, Linking, Platform,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
});

const ERR = {
  yetersiz_coin: 'Yetersiz coin.',
  hisse_limiti: 'Bir videoda en fazla 100 hisse tutabilirsin.',
  hisse_bitti: 'Bu videonun satışa açık hisseleri bitti.',
  yetersiz_hisse: 'Yeterli hissen yok.',
  video_var: 'Bu video zaten listede.',
  video_yok: 'Video bulunamadı.',
  reklam_limiti: 'Bugünkü reklam hakkın bitti.',
  gecersiz_adet: 'Geçersiz adet.',
};
const errText = (e) => {
  const m = (e && e.message) || '';
  const k = Object.keys(ERR).find((x) => m.includes(x));
  return k ? ERR[k] : 'Bir hata oluştu: ' + m;
};
const fmt = (n) => Math.round(n).toLocaleString('tr-TR');
const price = (r) => Math.ceil(1000000 / r);
const sellGross = (r) => Math.floor(1000000 / (r + 1));
const reelId = (u) => {
  const m = u.match(/instagram\.com\/(?:[^/]+\/)?(?:reels?|p|tv)\/([A-Za-z0-9_-]+)/i);
  return m ? m[1] : null;
};
const hue = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };

export default function App() {
  const [session, setSession] = useState(undefined);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  if (session === undefined) return <Center><ActivityIndicator color="#ff5c8f" /></Center>;
  return (
    <SafeAreaView style={s.root}>
      <StatusBar barStyle="light-content" />
      {session ? <Main /> : <Auth />}
    </SafeAreaView>
  );
}

const Center = ({ children }) => <View style={[s.root, { justifyContent: 'center', alignItems: 'center' }]}>{children}</View>;

function Auth() {
  const [signup, setSignup] = useState(false);
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      if (signup) {
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password: pass, options: { data: { username: name.trim() } } });
        if (error) throw error;
        if (!data.session) Alert.alert('E-postanı kontrol et', 'Hesabını onaylamak için sana bir e-posta gönderdik.');
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: pass });
        if (error) throw error;
      }
    } catch (e) { Alert.alert('Hata', e.message); }
    setBusy(false);
  };
  return (
    <View style={{ padding: 24, flex: 1, justifyContent: 'center' }}>
      <Text style={s.title}>Reels Borsası</Text>
      <Text style={s.mute}>{signup ? 'Yeni hesap oluştur, 5.000 coin ile başla.' : 'Giriş yap'}</Text>
      {signup && <TextInput style={s.input} placeholder="Kullanıcı adı" placeholderTextColor="#8a82a8" value={name} onChangeText={setName} autoCapitalize="none" />}
      <TextInput style={s.input} placeholder="E-posta" placeholderTextColor="#8a82a8" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" />
      <TextInput style={s.input} placeholder="Şifre (en az 6 karakter)" placeholderTextColor="#8a82a8" value={pass} onChangeText={setPass} secureTextEntry />
      <TouchableOpacity style={s.btnP} onPress={submit} disabled={busy}>
        <Text style={s.btnPT}>{busy ? '...' : signup ? 'Kayıt ol' : 'Giriş yap'}</Text>
      </TouchableOpacity>
      <TouchableOpacity onPress={() => setSignup(!signup)} style={{ marginTop: 16 }}>
        <Text style={[s.mute, { textAlign: 'center' }]}>{signup ? 'Zaten hesabın var mı? Giriş yap' : 'Hesabın yok mu? Kayıt ol'}</Text>
      </TouchableOpacity>
    </View>
  );
}

function Main() {
  const [tab, setTab] = useState('market');
  const [prof, setProf] = useState(null);
  const [vids, setVids] = useState([]);
  const [held, setHeld] = useState({});
  const [board, setBoard] = useState([]);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [p, v, h] = await Promise.all([
      supabase.from('profiles').select('username,coin,ads_day,ads_count').single(),
      supabase.from('videos').select('id,remaining').eq('removed', false).order('created_at', { ascending: false }),
      supabase.from('holdings').select('video_id'),
    ]);
    if (p.data) setProf(p.data);
    if (v.data) setVids(v.data);
    if (h.data) { const m = {}; h.data.forEach((x) => { m[x.video_id] = (m[x.video_id] || 0) + 1; }); setHeld(m); }
  }, []);
  const loadBoard = useCallback(async () => {
    const { data } = await supabase.rpc('leaderboard');
    if (data) setBoard(data);
  }, []);

  useEffect(() => {
    load(); loadBoard();
    const t = setInterval(() => { load(); if (tab === 'board') loadBoard(); }, 5000);
    return () => clearInterval(t);
  }, [tab, load, loadBoard]);

  const call = async (fn, args) => {
    if (busy) return;
    setBusy(true);
    const { error } = await supabase.rpc(fn, args);
    if (error) Alert.alert('Olmadı', errText(error));
    await load();
    setBusy(false);
  };
  const addVideo = async () => {
    const id = reelId(link.trim());
    if (!id) return Alert.alert('Geçersiz link', 'Bir Instagram Reels linki yapıştır.');
    await call('add_video', { p_video: id });
    setLink('');
  };

  const today = new Date().toISOString().slice(0, 10);
  const adsLeft = prof ? (prof.ads_day === today ? 5 - prof.ads_count : 5) : 0;
  let net = prof ? prof.coin : 0;
  vids.forEach((v) => { net += (held[v.id] || 0) * Math.floor(sellGross(v.remaining) * 0.95); });

  const renderVideo = ({ item: v }) => {
    const p = price(v.remaining), ch = (p / 1000 - 1) * 100, mine = held[v.id] || 0, h = hue(v.id);
    return (
      <View style={s.card}>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <TouchableOpacity onPress={() => Linking.openURL('https://www.instagram.com/reel/' + v.id + '/')}
            style={[s.thumb, { backgroundColor: `hsl(${h}, 70%, 42%)` }]}>
            <Text style={{ color: '#fff', fontSize: 20 }}>▶</Text>
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={s.price}>{fmt(p)} <Text style={{ fontSize: 13, color: ch >= 0 ? '#3ddc9b' : '#ff7a72' }}>{ch >= 0 ? '+' : ''}{ch.toFixed(1)}%</Text></Text>
            <Text style={s.mute}>reel/{v.id}</Text>
            <Text style={s.mute}>Kalan {fmt(v.remaining)} · Sende {mine}</Text>
          </View>
        </View>
        <View style={s.row}>
          <Btn t="Al" p onPress={() => call('buy_shares', { p_video: v.id, p_qty: 1 })} />
          <Btn t="10 al" onPress={() => call('buy_shares', { p_video: v.id, p_qty: 10 })} />
          <Btn t="Sat" off={!mine} onPress={() => call('sell_shares', { p_video: v.id, p_qty: 1 })} />
          <Btn t="Hepsini sat" off={!mine} onPress={() => call('sell_shares', { p_video: v.id, p_qty: mine })} />
        </View>
      </View>
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <View style={s.head}>
        <View style={s.stat}><Text style={s.statV}>{prof ? fmt(prof.coin) : '-'}</Text><Text style={s.mute}>coin</Text></View>
        <View style={s.stat}><Text style={s.statV}>{fmt(net)}</Text><Text style={s.mute}>net değer</Text></View>
      </View>
      <View style={s.tabs}>
        <Tab t="Piyasa" a={tab === 'market'} onPress={() => setTab('market')} />
        <Tab t="Sıralama" a={tab === 'board'} onPress={() => { setTab('board'); loadBoard(); }} />
        <Tab t="Çıkış" onPress={() => supabase.auth.signOut()} />
      </View>
      {tab === 'market' ? (
        <FlatList
          data={vids} keyExtractor={(v) => v.id} renderItem={renderVideo} extraData={held}
          contentContainerStyle={{ padding: 14 }}
          ListHeaderComponent={
            <View style={{ marginBottom: 12 }}>
              <View style={s.row}>
                <TextInput style={[s.input, { flex: 1, marginBottom: 0 }]} placeholder="Reels linkini yapıştır (1.000 coin)" placeholderTextColor="#8a82a8" value={link} onChangeText={setLink} autoCapitalize="none" />
                <Btn t="Ekle" p onPress={addVideo} />
              </View>
              <View style={[s.row, { marginTop: 10 }]}>
                <Btn t={`Reklam izle +500 (${adsLeft})`} off={adsLeft <= 0} onPress={() => call('claim_ad')} />
              </View>
            </View>
          }
          ListEmptyComponent={<Text style={[s.mute, { textAlign: 'center', marginTop: 30 }]}>Henüz video yok. İlk linki sen ekle.</Text>}
        />
      ) : (
        <FlatList
          data={board} keyExtractor={(b, i) => String(i)} contentContainerStyle={{ padding: 14 }}
          renderItem={({ item, index }) => (
            <View style={[s.card, { flexDirection: 'row', justifyContent: 'space-between' }]}>
              <Text style={s.text}>{index + 1}. {item.username}</Text>
              <Text style={s.text}>{fmt(item.net)}</Text>
            </View>
          )}
        />
      )}
    </View>
  );
}

const Btn = ({ t, onPress, p, off }) => (
  <TouchableOpacity onPress={onPress} disabled={off} style={[p ? s.btnP : s.btn, off && { opacity: 0.4 }]}>
    <Text style={p ? s.btnPT : s.btnT}>{t}</Text>
  </TouchableOpacity>
);
const Tab = ({ t, a, onPress }) => (
  <TouchableOpacity onPress={onPress} style={[s.tab, a && { borderBottomColor: '#ff5c8f' }]}>
    <Text style={[s.text, !a && { color: '#a69fc2' }]}>{t}</Text>
  </TouchableOpacity>
);

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#150f26', paddingTop: Platform.OS === 'android' ? StatusBar.currentHeight : 0 },
  title: { color: '#f1edfb', fontSize: 32, fontWeight: '800', marginBottom: 6 },
  text: { color: '#f1edfb', fontSize: 16, fontWeight: '600' },
  mute: { color: '#a69fc2', fontSize: 13 },
  input: { backgroundColor: '#201838', color: '#f1edfb', borderRadius: 12, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: '#33295a', fontSize: 15 },
  btn: { backgroundColor: '#2c2250', borderRadius: 10, paddingVertical: 10, paddingHorizontal: 14 },
  btnT: { color: '#f1edfb', fontWeight: '600' },
  btnP: { backgroundColor: '#ff5c8f', borderRadius: 10, paddingVertical: 10, paddingHorizontal: 14, alignItems: 'center' },
  btnPT: { color: '#fff', fontWeight: '700' },
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 10 },
  head: { flexDirection: 'row', gap: 10, padding: 14, paddingBottom: 4 },
  stat: { flex: 1, backgroundColor: '#201838', borderRadius: 14, padding: 12, borderWidth: 1, borderColor: '#33295a' },
  statV: { color: '#f1edfb', fontSize: 22, fontWeight: '800' },
  tabs: { flexDirection: 'row', paddingHorizontal: 14, marginTop: 8 },
  tab: { paddingVertical: 10, paddingHorizontal: 14, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  card: { backgroundColor: '#201838', borderRadius: 16, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: '#33295a' },
  thumb: { width: 56, height: 72, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  price: { color: '#f1edfb', fontSize: 24, fontWeight: '800' },
});

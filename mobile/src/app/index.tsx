import { useEffect, useState } from 'react';
import { Alert, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Picker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import * as Sharing from 'expo-sharing';
import { fetch } from 'expo/fetch';
import { useVideoPlayer, VideoView } from 'expo-video';

const labels = { sermon: '설교', reading: '성경봉독', praise: '찬양', group_prayer: '기도회' } as const;
type Kind = keyof typeof labels;
type Range = { start: number; end: number; evidence?: string };
type Analysis = { duration: number; candidates: Record<string, Range[]> };
type Selection = { kind: Kind; start: string; end: string };
const kinds = Object.keys(labels) as Kind[];
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const seconds = (n: number) => String(Math.round(n * 10) / 10);
const localTest = __DEV__ && process.env.EXPO_PUBLIC_LOCAL_TEST === '1';
const baseDefault = (process.env.EXPO_PUBLIC_API_URL || '').replace(/\/$/, '');

function Preview({ uri, start }: { uri: string; start: number | null }) {
  const player = useVideoPlayer(uri);
  useEffect(() => { if (start !== null) { player.seekBy(start - player.currentTime); player.play(); } }, [player, start]);
  return <VideoView player={player} nativeControls contentFit="contain" style={styles.video} />;
}

function Button({ title, onPress, disabled = false, secondary = false }: {
  title: string; onPress: () => void; disabled?: boolean; secondary?: boolean
}) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={[styles.button, secondary && styles.secondary, disabled && styles.disabled]}>
    <Text style={[styles.buttonText, secondary && styles.secondaryText]}>{title}</Text>
  </Pressable>;
}

export default function Home() {
  const [base, setBase] = useState(baseDefault);
  const [token, setToken] = useState('');
  const [loaded, setLoaded] = useState(Platform.OS === 'web' || localTest);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [invite, setInvite] = useState('');
  const [file, setFile] = useState<{ uri: string; name: string } | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [selected, setSelected] = useState<Selection[]>([]);
  const [preview, setPreview] = useState<number | null>(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [output, setOutput] = useState('');
  const [settings, setSettings] = useState(false);

  useEffect(() => {
    if (Platform.OS === 'web' || localTest) return;
    Promise.all([SecureStore.getItemAsync('server'), SecureStore.getItemAsync('session')])
      .then(([server, session]) => { if (server) setBase(server); if (server && session) setToken(session); })
      .catch(() => {}).finally(() => setLoaded(true));
  }, []);

  function serverUrl() {
    const url = base.trim().replace(/\/$/, '');
    const lan = /^http:\/\/(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3}):(\d+)$/.exec(url);
    const privateLan = !!lan && lan.slice(1, 5).every(v => Number(v) <= 255) &&
      (Number(lan[1]) === 10 || (Number(lan[1]) === 192 && Number(lan[2]) === 168) ||
      (Number(lan[1]) === 172 && Number(lan[2]) >= 16 && Number(lan[2]) <= 31));
    if (!/^https:\/\/[^/]+$/i.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?$/i.test(url) && !(__DEV__ && privateLan))
      throw new Error('HTTPS 서버 주소를 입력해 주세요.');
    return url;
  }
  async function jsonResponse(response: Awaited<ReturnType<typeof fetch>>) {
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || '서버 요청에 실패했어요.');
    return data;
  }
  const authHeaders = (): Record<string, string> => localTest ? { 'X-Malssumcut-Client': 'mobile' } : { Authorization: 'Bearer ' + token, 'X-Malssumcut-Client': 'mobile' };
  async function account(action: 'login' | 'register') {
    setMessage(''); setBusy('로그인 중');
    try {
      const url = serverUrl();
      const data = await jsonResponse(await fetch(url + '/api/auth/' + action, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Malssumcut-Client': 'mobile' },
        body: JSON.stringify({ email, password, invite }),
      }));
      if (!data.token) throw new Error('호스팅 서버 계정 연결이 필요해요.');
      if (Platform.OS !== 'web') {
        await SecureStore.setItemAsync('server', url);
        await SecureStore.setItemAsync('session', data.token);
      }
      setBase(url); setToken(data.token); setPassword(''); setSettings(false);
    } catch (e) { setMessage(String(e instanceof Error ? e.message : e)); }
    finally { setBusy(''); }
  }
  async function logout(remove = false) {
    setMessage(''); setBusy('계정 처리 중');
    try {
      await jsonResponse(await fetch(serverUrl() + '/api/auth/' + (remove ? 'delete' : 'logout'), {
        method: 'POST', headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      }));
      if (Platform.OS !== 'web') await SecureStore.deleteItemAsync('session');
      setToken(''); setPassword(''); setAnalysis(null); setFile(null); setOutput('');
    } catch (e) { setMessage(String(e instanceof Error ? e.message : e)); }
    finally { setBusy(''); }
  }
  async function pick() {
    setMessage('');
    try {
      const result = await Picker.getDocumentAsync({ type: 'video/*', copyToCacheDirectory: true });
      if (!result.canceled) {
        const asset = result.assets[0];
        setFile({ uri: asset.uri, name: asset.name }); setAnalysis(null);
        setSelected([]); setOutput(''); setPreview(null);
      }
    } catch (e) { setMessage(String(e)); }
  }
  async function analyze() {
    if (!file) return;
    setBusy('영상 업로드 및 음성 분석 중'); setMessage(''); setOutput('');
    try {
      const url = serverUrl();
      const result = await jsonResponse(await fetch(url + '/api/analyze', {
        method: 'POST', headers: { ...authHeaders(), 'X-Malssumcut-Local': '1', 'Content-Type': 'application/octet-stream' },
        body: new File(file.uri),
      }));
      for (;;) {
        await delay(3000);
        const job = await jsonResponse(await fetch(url + '/api/jobs/' + result.job, { headers: authHeaders() }));
        if (job.state === 'error') throw new Error(job.error);
        if (job.state === 'done') {
          const data = job.result as Analysis;
          setAnalysis(data);
          const first = data.candidates.sermon?.[0];
          setSelected(first ? [{ kind: 'sermon', start: seconds(first.start), end: seconds(first.end) }] : []);
          setMessage(first ? '설교 구간을 제안했어요. 시간을 확인해 주세요.' : '설교 전환을 찾지 못했어요. 다른 구간을 선택하거나 시간을 입력해 주세요.');
          break;
        }
      }
    } catch (e) { setMessage(String(e instanceof Error ? e.message : e)); }
    finally { setBusy(''); }
  }
  function toggle(kind: Kind) {
    setOutput('');
    if (selected.some(s => s.kind === kind)) { setSelected(selected.filter(s => s.kind !== kind)); return; }
    if (selected.length >= 2) { setMessage('최대 두 구간까지 선택할 수 있어요.'); return; }
    const range = analysis?.candidates[kind]?.[0];
    setSelected([...selected, { kind, start: seconds(range?.start ?? 0), end: seconds(range?.end ?? Math.min(60, analysis?.duration ?? 60)) }]);
    setMessage(range ? '' : '제안 구간이 없어 시간을 직접 입력해 주세요.');
  }
  function update(kind: Kind, field: 'start' | 'end', value: string) {
    setSelected(selected.map(s => s.kind === kind ? { ...s, [field]: value } : s)); setOutput('');
  }
  async function render() {
    if (!file || !analysis) return;
    const ranges = selected.map(s => ({ start: Number(s.start), end: Number(s.end) }));
    if (!ranges.length || ranges.some(r => !Number.isFinite(r.start) || !Number.isFinite(r.end) || r.start < 0 || r.end <= r.start || r.end > analysis.duration)) {
      setMessage('영상 길이 안에서 시작과 끝 시간을 확인해 주세요.'); return;
    }
    setBusy('영상 편집 중'); setMessage('');
    let destination: File | null = null;
    try {
      const response = await fetch(serverUrl() + '/api/render', {
        method: 'POST', headers: { ...authHeaders(), 'X-Malssumcut-Local': '1', 'Content-Type': 'application/octet-stream', 'X-Malssumcut-Ranges': JSON.stringify(ranges) },
        body: new File(file.uri),
      });
      if (!response.ok) { const data = await response.json(); throw new Error(data.error || '편집 실패'); }
      destination = new File(Paths.cache, 'malssumcut-' + Date.now() + '.mp4');
      destination.create();
      const handle = destination.open();
      try {
        if (!response.body) throw new Error('영상 응답을 읽지 못했어요.');
        const reader = response.body.getReader();
        for (;;) { const part = await reader.read(); if (part.done) break; await handle.writeBytes(part.value); }
      } finally { handle.close(); }
      setOutput(destination.uri); setMessage('편집 영상이 준비됐어요. 공유 메뉴에서 저장할 수 있어요.');
    } catch (e) { if (destination?.exists) destination.delete(); setMessage(String(e instanceof Error ? e.message : e)); }
    finally { setBusy(''); }
  }
  async function share() {
    try {
      if (!await Sharing.isAvailableAsync()) throw new Error('이 기기에서는 공유를 지원하지 않아요.');
      await Sharing.shareAsync(output, { mimeType: 'video/mp4', dialogTitle: '편집 영상 공유' });
    } catch (e) { setMessage(String(e)); }
  }
  function confirmDelete() {
    if (password.length < 12) { setMessage('계정 삭제를 위해 비밀번호를 입력해 주세요.'); return; }
    Alert.alert('계정 삭제', '계정과 로그인 세션이 영구 삭제돼요.', [
      { text: '취소', style: 'cancel' }, { text: '삭제', style: 'destructive', onPress: () => void logout(true) },
    ]);
  }

  return <SafeAreaView style={styles.safe}><ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <Text style={styles.eyebrow}>MALSSUMCUT</Text>
    <Text style={styles.title}>말씀컷</Text>
    <Text style={styles.subtitle}>예배 영상에서 필요한 순서를 골라 하나의 영상으로 편집하세요.</Text>
    {!loaded ? <Text>불러오는 중</Text> : !token && !localTest ? <View style={styles.card}>
      <Text style={styles.heading}>계정 연결</Text>
      <Text style={styles.note}>영상은 분석과 편집을 위해 연결된 서버로 전송돼요.</Text>
      <TextInput style={styles.input} value={base} onChangeText={setBase} placeholder="https://서버주소" autoCapitalize="none" keyboardType="url" />
      <TextInput style={styles.input} value={email} onChangeText={setEmail} placeholder="이메일" autoCapitalize="none" keyboardType="email-address" />
      <TextInput style={styles.input} value={password} onChangeText={setPassword} placeholder="비밀번호 12자 이상" secureTextEntry />
      <TextInput style={styles.input} value={invite} onChangeText={setInvite} placeholder="베타 초대 코드 (가입 시)" autoCapitalize="none" />
      <Button title="로그인" disabled={!!busy} onPress={() => void account('login')} />
      <Button title="계정 만들기" secondary disabled={!!busy} onPress={() => void account('register')} />
      <Button title="개인정보 안내" secondary onPress={() => { try { void Linking.openURL(serverUrl() + '/privacy.html'); } catch (e) { setMessage(String(e)); } }} />
    </View> : <>
      <View style={styles.card}>
        <Text style={styles.heading}>1. 예배 영상</Text>
        <Button title={file ? '영상 변경' : '영상 선택'} disabled={!!busy} onPress={() => void pick()} />
        {file && <Text style={styles.note}>{file.name}</Text>}
        {file && <Preview key={file.uri} uri={file.uri} start={preview} />}
        {file && <Button title="AI 음성 분석" disabled={!!busy} onPress={() => void analyze()} />}
      </View>
      {analysis && <View style={styles.card}>
        <Text style={styles.heading}>2. 순서 선택</Text>
        <Text style={styles.note}>최대 두 개를 선택하면 원래 예배 순서대로 합쳐져요. 시간 단위는 초예요.</Text>
        {kinds.map(kind => <Pressable key={kind} accessibilityRole="checkbox"
          accessibilityState={{ checked: selected.some(s => s.kind === kind) }}
          onPress={() => toggle(kind)} disabled={!!busy} style={styles.choice}>
          <Text style={styles.choiceText}>{selected.some(s => s.kind === kind) ? '☑' : '□'}  {labels[kind]}</Text>
          <Text style={styles.note}>{analysis.candidates[kind]?.length || 0}개 제안</Text>
        </Pressable>)}
        {selected.map(s => <View key={s.kind} style={styles.range}>
          <Text style={styles.choiceText}>{labels[s.kind]}</Text>
          <View style={styles.row}>
            <TextInput style={[styles.input, styles.flex]} value={s.start} keyboardType="decimal-pad" onChangeText={v => update(s.kind, 'start', v)} accessibilityLabel="시작 초" />
            <TextInput style={[styles.input, styles.flex]} value={s.end} keyboardType="decimal-pad" onChangeText={v => update(s.kind, 'end', v)} accessibilityLabel="끝 초" />
          </View>
          <Button secondary title="시작 구간 미리보기" onPress={() => setPreview(Number(s.start) || 0)} />
          {(analysis.candidates[s.kind] || []).map((r, i) => <Button key={i} secondary title={'제안 ' + (i + 1) + ' · ' + seconds(r.start) + '초'}
            onPress={() => { setSelected(selected.map(x => x.kind === s.kind ? { ...x, start: seconds(r.start), end: seconds(r.end) } : x)); setOutput(''); }} />)}
        </View>)}
        <Button title="선택 영상 편집" disabled={!!busy || !selected.length} onPress={() => void render()} />
        {output && <Button title="완성 영상 저장·공유" secondary onPress={() => void share()} />}
      </View>}
      {!localTest && <><Button secondary title="계정 설정" onPress={() => setSettings(!settings)} />
      {settings && <View style={styles.card}>
        <TextInput style={styles.input} value={password} onChangeText={setPassword} secureTextEntry placeholder="삭제 시 비밀번호 입력" />
        <Button secondary title="로그아웃" disabled={!!busy} onPress={() => void logout()} />
        <Button secondary title="계정 삭제" disabled={!!busy} onPress={confirmDelete} />
        <Button secondary title="웹 말씀컷 열기" onPress={() => void Linking.openURL(serverUrl())} />
      </View>}</>}
    </>}
    {!!busy && <Text style={styles.notice}>{busy}… 앱을 열어 둬 주세요.</Text>}
    {!!message && <Text accessibilityRole="alert" style={styles.notice}>{message}</Text>}
  </ScrollView></SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#eef3ef' },
  content: { padding: 22, gap: 14, width: '100%', maxWidth: 720, alignSelf: 'center' },
  eyebrow: { color: '#397257', fontSize: 12, fontWeight: '700', letterSpacing: 2, marginTop: 8 },
  title: { color: '#183e30', fontSize: 38, fontWeight: '800' },
  subtitle: { color: '#466254', fontSize: 16, lineHeight: 24, marginBottom: 6 },
  card: { backgroundColor: '#fff', padding: 18, borderRadius: 18, gap: 10 },
  heading: { fontSize: 22, fontWeight: '700', color: '#183e30' },
  note: { color: '#52675c', fontSize: 14, lineHeight: 21 },
  input: { borderWidth: 1, borderColor: '#c4d2c8', borderRadius: 10, padding: 12, color: '#183e30', fontSize: 16 },
  button: { backgroundColor: '#205c43', padding: 13, borderRadius: 10, alignItems: 'center' },
  secondary: { backgroundColor: '#e7f0e9' },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  secondaryText: { color: '#205c43' },
  disabled: { opacity: 0.5 },
  video: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#15251d', borderRadius: 10 },
  choice: { padding: 12, borderRadius: 10, backgroundColor: '#f1f5f1', flexDirection: 'row', justifyContent: 'space-between' },
  choiceText: { color: '#183e30', fontWeight: '700', fontSize: 16 },
  range: { gap: 8, paddingVertical: 8 },
  row: { flexDirection: 'row', gap: 8 },
  flex: { flex: 1 },
  notice: { color: '#234c39', lineHeight: 22, padding: 12, backgroundColor: '#dcebe0', borderRadius: 10 },
});

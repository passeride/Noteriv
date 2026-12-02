import { MIN_NOTE_FONT_SIZE, MAX_NOTE_FONT_SIZE } from "../../packages/appearance/note-text";
import React, { useCallback, useState, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Switch,
  TextInput,
  StyleSheet,
  Alert,
  ActivityIndicator,
  Modal,
  FlatList,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { BUILT_IN_THEMES, AccentColors, ThemeDefinition } from '@/constants/theme';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/context/ThemeContext';
import { KEYS } from '@/lib/storage';
import * as GitSync from '@/lib/provider-sync';
import * as VaultOps from '@/lib/vault';
import { fileExists } from '@/lib/file-system';
import { vaultFileUri } from '@/lib/sync-state';
import NativeGitSettings from '@/components/NativeGitSettings';
import { removeItem as removeStoredItem } from '@/lib/storage';
import { setItem } from '@/lib/storage';
import * as WebDav from '@/lib/webdav-sync';
import * as Certificates from '@/lib/client-certificate';
import { loadSnippets } from '@/lib/css-snippets';
import { getInstalledPlugins, getEnabledPluginIds } from '@/lib/plugins';
import {
  CommunityThemeEntry,
  fetchCommunityThemes,
  installCommunityTheme,
  loadCustomThemes,
} from '@/lib/community';
import Constants from 'expo-constants';
import { usePluginEntries } from '@/components/MobilePluginHost';
import type { FileDrawerOpening, LivePreviewReplacement } from '@/types';
import { androidInk, isBoox } from '@/lib/android-ink';
import { HANDWRITING_LANGUAGES, type HandwritingLanguage } from '@/lib/handwriting';

const AUTO_SAVE_OPTIONS = [
  { label: 'Off', value: 0 },
  { label: '10s', value: 10 },
  { label: '30s', value: 30 },
  { label: '1m', value: 60 },
  { label: '5m', value: 300 },
];

const LIVE_PREVIEW_OPTIONS: { label: string; value: LivePreviewReplacement }[] = [
  { label: 'Off', value: 'off' },
  { label: 'Read', value: 'read' },
  { label: 'Read and Write', value: 'both' },
];

const TAB_SIZE_OPTIONS = [2, 4, 8];

export default function SettingsScreen() {
  const { settings, updateSettings, vault, vaults, refreshFiles, refreshVaults, syncGit, syncWebDav } = useApp();
  const { colors, metrics } = useTheme();
  const { section } = useLocalSearchParams<{ section?: string }>();
  const categories = ['Appearance', 'Writing', 'Vault', 'Extensions', 'About'] as const;
  const [category, setCategory] = useState<typeof categories[number]>(section === 'vault' ? 'Vault' : section === 'writing' ? 'Writing' : 'Appearance');
  const router = useRouter();
  const pluginSettings = usePluginEntries().filter(entry => entry.kind === 'settings');
  const [homeFile, setHomeFile] = useState('');
  useEffect(() => setHomeFile(vault?.homeFile ?? ''), [vault?.id, vault?.homeFile]);

  const saveHomeFile = async () => {
    if (!vault) return;
    const value = homeFile.trim();
    const segments = value.split('/');
    if (value && segments.some(segment => !segment || segment.startsWith('.') || segment.includes('\\'))) {
      Alert.alert('Start note', 'Enter a note path inside this vault, such as Projects/Home.md.');
      return;
    }
    if (value && (!/\.(md|markdown)$/i.test(value) || !fileExists(vaultFileUri(vault.path, value)))) {
      Alert.alert('Start note', 'Choose an existing Markdown note.');
      return;
    }
    try {
      await VaultOps.updateVault(vault.id, { homeFile: value });
      await refreshVaults();
    } catch (error) {
      Alert.alert('Start note', error instanceof Error ? error.message : String(error));
    }
  };


  // Git sync state
  const [tokenInput, setTokenInput] = useState('');
  const [showTokenModal, setShowTokenModal] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Repo picker state (inside token modal)
  const [validatingToken, setValidatingToken] = useState(false);
  const [ghUser, setGhUser] = useState<string | null>(null);
  const [repos, setRepos] = useState<{ id: number; name: string; full_name: string; clone_url: string; private: boolean; default_branch: string }[]>([]);
  const [selectedRepoUrl, setSelectedRepoUrl] = useState<string | null>(null);
  const [tokenStep, setTokenStep] = useState<'token' | 'repo'>('token');

  // Ecosystem counts
  const [snippetCount, setSnippetCount] = useState(0);
  const [pluginCount, setPluginCount] = useState(0);
  const [enabledPluginCount, setEnabledPluginCount] = useState(0);

  // Community themes
  const [communityThemes, setCommunityThemes] = useState<CommunityThemeEntry[]>([]);
  const [customThemes, setCustomThemes] = useState<ThemeDefinition[]>([]);
  const [showCommunityThemes, setShowCommunityThemes] = useState(false);
  const [loadingCommunityThemes, setLoadingCommunityThemes] = useState(false);
  const [installingThemeId, setInstallingThemeId] = useState<string | null>(null);

  // WebDAV sync state
  const [davUrl, setDavUrl] = useState('');
  const [davUser, setDavUser] = useState('');
  const [davPassword, setDavPassword] = useState('');
  const [davPath, setDavPath] = useState('/Noteriv');
  const [davBusy, setDavBusy] = useState(false);
  const [davError, setDavError] = useState<string | null>(null);
  const [davStatus, setDavStatus] = useState<string | null>(null);
  const [davLastSync, setDavLastSync] = useState<string | null>(null);
  // The client certificate picked in the form, before the vault is connected. Android only.
  const [davCertificate, setDavCertificate] = useState<string | null>(null);
  const certificatesSupported = Certificates.supported();

  useEffect(() => {
    setDavUrl(vault?.webdav?.url ?? '');
    setDavUser(vault?.webdav?.username ?? '');
    setDavPath(vault?.webdav?.remotePath ?? '/Noteriv');
    setDavPassword('');
    setDavCertificate(null);
    setDavError(null);
    setDavStatus(null);
    setDavLastSync(null);
  }, [vault?.id, vault?.webdav?.url, vault?.webdav?.username, vault?.webdav?.remotePath]);

  // Load ecosystem counts and custom themes
  useEffect(() => {
    if (vault?.path) {
      loadSnippets(vault.path).then((snippets) => setSnippetCount(snippets.length));
      getInstalledPlugins(vault.path).then((plugins) => setPluginCount(plugins.length));
      getEnabledPluginIds(vault.path).then((ids) => setEnabledPluginCount(ids.length));
      loadCustomThemes(vault.path).then(setCustomThemes);
    }
  }, [vault?.path]);

  const handleValidateToken = useCallback(async () => {
    if (!tokenInput.trim()) return;
    setValidatingToken(true);
    try {
      const userRes = await fetch('https://api.github.com/user', {
        headers: { Authorization: `token ${tokenInput.trim()}` },
      });
      if (!userRes.ok) {
        Alert.alert('Invalid Token', 'Could not authenticate. Check your token has the "repo" scope.');
        setValidatingToken(false);
        return;
      }
      const user = await userRes.json();
      setGhUser(user.login);

      const reposRes = await fetch('https://api.github.com/user/repos?per_page=100&sort=updated', {
        headers: { Authorization: `token ${tokenInput.trim()}` },
      });
      if (reposRes.ok) {
        setRepos(await reposRes.json());
      }
      setTokenStep('repo');
    } catch {
      Alert.alert('Error', 'Network error. Check your connection.');
    } finally {
      setValidatingToken(false);
    }
  }, [tokenInput]);

  const handleSaveTokenAndRepo = useCallback(async () => {
    if (!vault || !tokenInput.trim() || !selectedRepoUrl) return;
    const { updateVault } = await import('@/lib/vault');
    const branch = repos.find(repo => repo.clone_url === selectedRepoUrl)?.default_branch || 'main';

    // Reset modal state
    setTokenInput('');
    setSelectedRepoUrl(null);
    setTokenStep('token');
    setRepos([]);
    setGhUser(null);
    setShowTokenModal(false);

    // Trigger immediate sync
    setSyncing(true);
    try {
      const result = await syncGit(vault.id, async () => {
        await updateVault(vault.id, { gitRemote: selectedRepoUrl, gitProvider: 'github', gitBranch: branch });
        await GitSync.saveCredentials(vault.id, { username: ghUser ?? undefined, token: tokenInput.trim() });
        await refreshVaults();
        return GitSync.sync(vault.path, tokenInput.trim(), selectedRepoUrl, branch, 'github');
      });
      if (result.errors.length) Alert.alert('Git sync', result.errors.join('\n'));
    } catch (err) {
      Alert.alert('Git sync', err instanceof Error ? err.message : String(err));
    } finally {
      setSyncing(false);
    }
  }, [vault, tokenInput, selectedRepoUrl, ghUser, refreshVaults, repos, syncGit]);

  const handleSaveWebDav = useCallback(async () => {
    if (!vault || vault.gitRemote || !davUrl.trim() || !davUser.trim() || !davPassword) return;
    const cfg: WebDav.WebDavConfig = {
      url: davUrl.trim(),
      username: davUser.trim(),
      password: davPassword,
      remotePath: davPath.trim() || '/',
      ...(davCertificate ? { clientCertificate: davCertificate } : {}),
    };
    setDavError(null);
    setDavStatus(null);
    setDavBusy(true);
    try {
      const other = WebDav.vaultSharingFolder(vaults, vault.id, cfg);
      if (other) {
        setDavError(`The vault "${other}" already syncs with this folder. Two vaults in one folder would be mixed into each other: choose another remote folder.`);
        return;
      }
      // Ask the server first: details that cannot work are not saved, and the
      // reason is shown under the form instead of a "connected" vault that never syncs.
      await WebDav.testConnection(cfg);
      const { updateVault } = await import('@/lib/vault');
      const webdav = {
        url: cfg.url,
        username: cfg.username,
        remotePath: cfg.remotePath,
        ...(davCertificate ? { clientCertificate: davCertificate } : {}),
      };
      await setItem(KEYS.WEBDAV_PASSWORD(vault.id), cfg.password);
      await updateVault(vault.id, { webdav });
      setDavPassword('');
      setDavCertificate(null);
      try {
        const outcome = await syncWebDav({ ...vault, webdav }, cfg);
        setDavLastSync(new Date().toLocaleTimeString());
        setDavStatus(WebDav.describeOutcome(outcome));
        refreshFiles();
      } catch (err) {
        setDavStatus(`Sync failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      // From here on the vault syncs by itself.
      await refreshVaults();
    } catch (err) {
      setDavError(err instanceof Error ? err.message : String(err));
    } finally {
      setDavBusy(false);
    }
  }, [vault, vaults, davUrl, davUser, davPassword, davPath, davCertificate, syncWebDav, refreshFiles, refreshVaults]);

  /** The form's "Client certificate" row: open the phone's list of installed certificates. */
  const handlePickFormCertificate = useCallback(async () => {
    setDavError(null);
    try {
      const picked = await Certificates.choose(davUrl, davCertificate);
      if (picked) {
        setDavCertificate(picked);
      } else if (!davCertificate) {
        setDavError('No certificate was chosen. If the list was empty, install the certificate first in the phone\'s settings: Security > Encryption & credentials > Install a certificate > VPN & app user certificate.');
      }
    } catch (err) {
      setDavError(err instanceof Error ? err.message : String(err));
    }
  }, [davUrl, davCertificate]);

  /** Change or remove the certificate of a vault that is already connected, and try it at once. */
  const applyVaultCertificate = useCallback(async (alias: string | null) => {
    if (!vault?.webdav) return;
    const { clientCertificate: _before, ...rest } = vault.webdav;
    const webdav = alias ? { ...rest, clientCertificate: alias } : rest;
    const { updateVault } = await import('@/lib/vault');
    await updateVault(vault.id, { webdav });
    if (!alias) await Certificates.forget();
    await refreshVaults();
    setDavBusy(true);
    setDavStatus(null);
    try {
      const target = { ...vault, webdav };
      const cfg = await WebDav.vaultConfig(target);
      if (!cfg) return;
      // So the line under the address says straight away whether the server accepts it.
      const outcome = await syncWebDav(target, cfg);
      setDavLastSync(new Date().toLocaleTimeString());
      setDavStatus(WebDav.describeOutcome(outcome));
      refreshFiles();
    } catch (err) {
      setDavStatus(`Sync failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setDavBusy(false);
    }
  }, [vault, syncWebDav, refreshFiles, refreshVaults]);

  const handleVaultCertificate = useCallback(async () => {
    if (!vault?.webdav) return;
    const current = vault.webdav.clientCertificate ?? null;
    const pick = async () => {
      try {
        const picked = await Certificates.choose(vault.webdav?.url ?? '', current);
        if (picked) {
          await applyVaultCertificate(picked);
        } else if (!current) {
          setDavStatus('No certificate was chosen. If the list was empty, install the certificate first in the phone\'s settings: Security > Encryption & credentials > Install a certificate > VPN & app user certificate.');
        }
      } catch (err) {
        setDavStatus(`Sync failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    };
    if (!current) {
      await pick();
      return;
    }
    Alert.alert('Client certificate', `This vault shows the certificate "${current}" to its WebDAV server.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => { applyVaultCertificate(null); } },
      { text: 'Choose another', onPress: () => { pick(); } },
    ]);
  }, [vault, applyVaultCertificate]);

  const handleWebDavSyncNow = useCallback(async () => {
    if (!vault?.webdav) return;
    setDavBusy(true);
    setDavStatus(null);
    try {
      const cfg = await WebDav.vaultConfig(vault);
      if (!cfg) {
        setDavStatus('Sync failed: the password for this server is no longer stored. Disconnect and connect again.');
        return;
      }
      const outcome = await syncWebDav(vault, cfg);
      setDavLastSync(new Date().toLocaleTimeString());
      setDavStatus(WebDav.describeOutcome(outcome));
      refreshFiles();
    } catch (err) {
      setDavStatus(`Sync failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setDavBusy(false);
    }
  }, [vault, syncWebDav, refreshFiles]);

  const handleDisconnectWebDav = useCallback(() => {
    if (!vault) return;
    Alert.alert('Disconnect WebDAV', 'Stop syncing this vault with the server? Your notes stay on the phone and on the server.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Disconnect',
        style: 'destructive',
        onPress: async () => {
          const { updateVault } = await import('@/lib/vault');
          await updateVault(vault.id, { webdav: null });
          await removeStoredItem(KEYS.WEBDAV_PASSWORD(vault.id));
          await Certificates.forget();
          setDavStatus(null);
          setDavLastSync(null);
          await refreshVaults();
        },
      },
    ]);
  }, [vault, refreshVaults]);

  const handleBrowseCommunityThemes = useCallback(async () => {
    if (showCommunityThemes) {
      setShowCommunityThemes(false);
      return;
    }
    setShowCommunityThemes(true);
    if (communityThemes.length === 0) {
      setLoadingCommunityThemes(true);
      try {
        const themes = await fetchCommunityThemes();
        setCommunityThemes(themes);
      } finally {
        setLoadingCommunityThemes(false);
      }
    }
  }, [showCommunityThemes, communityThemes.length]);

  const handleInstallTheme = useCallback(
    async (entry: CommunityThemeEntry) => {
      if (!vault?.path) return;
      setInstallingThemeId(entry.id);
      try {
        const theme = await installCommunityTheme(vault.path, entry);
        if (theme) {
          setCustomThemes((prev) =>
            [...prev.filter((t) => t.id !== theme.id), theme].sort((a, b) =>
              a.name.localeCompare(b.name)
            )
          );
          Alert.alert('Installed', `"${entry.name}" theme has been installed.`);
        } else {
          Alert.alert('Error', 'Failed to install theme.');
        }
      } catch {
        Alert.alert('Error', 'Failed to install theme.');
      } finally {
        setInstallingThemeId(null);
      }
    },
    [vault?.path]
  );

  const handleResetApp = useCallback(() => {
    Alert.alert(
      'Reset App',
      'This will delete all vaults, settings, and data. You will go through setup again. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset Everything',
          style: 'destructive',
          onPress: async () => {
            for (const item of await VaultOps.getVaults()) {
              await removeStoredItem(KEYS.GITHUB_TOKEN(item.id));
              await removeStoredItem(KEYS.GIT_TOKEN(item.id));
              await removeStoredItem(KEYS.GIT_CREDENTIALS(item.id));
            }
            await AsyncStorage.clear();
            router.replace('/setup');
          },
        },
      ]
    );
  }, [router]);

  const renderSectionHeader = useCallback(
    (title: string, icon: keyof typeof Ionicons.glyphMap) => (
      <View style={s.sectionHeader}>
        <Ionicons name={icon} size={18} color={colors.accent} />
        <Text style={[s.sectionTitle, { color: colors.accent }]}>{title}</Text>
      </View>
    ),
    [colors]
  );

  const renderToggle = useCallback(
    (label: string, value: boolean, onToggle: (val: boolean) => void) => (
      <View style={[s.settingRow, { borderBottomColor: colors.border }]}>
        <Text style={[s.settingLabel, { color: colors.textPrimary }]}>{label}</Text>
        <Switch
          value={value}
          onValueChange={onToggle}
          trackColor={{ false: colors.border, true: colors.accent }}
          thumbColor={colors.textPrimary}
        />
      </View>
    ),
    [colors]
  );

  const renderPicker = useCallback(
    (
      label: string,
      options: { label: string; value: number | string }[],
      currentValue: number | string,
      onSelect: (val: number | string) => void
    ) => (
      <View style={[s.settingRow, { borderBottomColor: colors.border }]}>
        <Text style={[s.settingLabel, { color: colors.textPrimary }]}>{label}</Text>
        <View style={s.pickerRow}>
          {options.map((opt) => (
            <TouchableOpacity
              key={String(opt.value)}
              accessibilityRole="button"
              accessibilityState={{ selected: currentValue === opt.value }}
              style={[
                s.pickerOption,
                { backgroundColor: colors.border },
                currentValue === opt.value && { backgroundColor: colors.accent },
              ]}
              onPress={() => onSelect(opt.value)}
            >
              <Text
                style={[
                  s.pickerOptionText,
                  { color: colors.textSecondary },
                  currentValue === opt.value && { color: colors.bgPrimary },
                ]}
              >
                {opt.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
    ),
    [colors]
  );

  const renderSlider = useCallback(
    (
      label: string,
      value: number,
      min: number,
      max: number,
      step: number,
      formatter: (v: number) => string,
      onUpdate: (val: number) => void
    ) => (
      <View style={[s.settingRow, { borderBottomColor: colors.border }]}>
        <View style={s.sliderHeader}>
          <Text style={[s.settingLabel, { color: colors.textPrimary }]}>{label}</Text>
          <Text style={[s.sliderValue, { color: colors.accent }]}>
            {formatter(value)}
          </Text>
        </View>
        <View style={s.sliderTrack}>
          {Array.from(
            { length: Math.round((max - min) / step) + 1 },
            (_, i) => min + i * step
          ).map((v) => {
            const rounded = Math.round(v * 10) / 10;
            const isActive = rounded <= value;
            return (
              <TouchableOpacity
                key={rounded}
                style={[
                  s.sliderDot,
                  { backgroundColor: colors.border },
                  isActive && { backgroundColor: colors.accent + '60' },
                  rounded === value && {
                    backgroundColor: colors.accent,
                    width: 20,
                    height: 20,
                    borderRadius: 10,
                  },
                ]}
                onPress={() => onUpdate(rounded)}
              />
            );
          })}
        </View>
      </View>
    ),
    [colors]
  );

  const renderThemeCard = useCallback(
    (theme: ThemeDefinition) => {
      const isActive = settings.theme === theme.id;
      const previewColors = [
        theme.colors.bgPrimary,
        theme.colors.accent,
        theme.colors.green,
        theme.colors.red,
        theme.colors.yellow,
        theme.colors.blue,
      ];
      return (
        <TouchableOpacity
          key={theme.id}
          style={[
            s.themeCard,
            { backgroundColor: theme.colors.bgTertiary, borderColor: theme.colors.border },
            isActive && { borderColor: colors.accent, borderWidth: 2 },
          ]}
          onPress={() => updateSettings({ theme: theme.id })}
        >
          <View style={s.themeCardHeader}>
            <Text
              style={[
                s.themeCardName,
                { color: theme.colors.textPrimary },
              ]}
              numberOfLines={1}
            >
              {theme.name}
            </Text>
            {isActive && (
              <Ionicons name="checkmark-circle" size={18} color={colors.accent} />
            )}
          </View>
          <View style={s.themeColorBar}>
            {previewColors.map((c, i) => (
              <View
                key={i}
                style={[s.themeColorDot, { backgroundColor: c }]}
              />
            ))}
          </View>
        </TouchableOpacity>
      );
    },
    [settings.theme, colors, updateSettings]
  );

  const appVersion =
    Constants.expoConfig?.version ??
    Constants.manifest2?.extra?.expoClient?.version ??
    '1.0.0';

  return (
    <ScrollView
      style={[s.container, { backgroundColor: colors.bgPrimary }]}
      contentContainerStyle={s.contentContainer}
    >
      <View accessibilityRole="tablist" style={s.categoryList}>
        {categories.map(item => (
          <TouchableOpacity key={item} accessibilityRole="tab" accessibilityState={{ selected: category === item }}
            onPress={() => setCategory(item)} style={[s.categoryButton, { borderRadius: metrics.controlRadius },
              category === item && { backgroundColor: colors.accent + '18' }]}>
            <Text style={{ color: category === item ? colors.accent : colors.textSecondary, fontWeight: '600' }}>{item}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {category === 'Extensions' && pluginSettings.length > 0 && (
        <>
          {renderSectionHeader('Plugin settings', 'extension-puzzle-outline')}
          <View style={[s.section, { backgroundColor: colors.bgSecondary, borderRadius: metrics.panelRadius }]}>
            {pluginSettings.map(entry => (
              <TouchableOpacity key={entry.label + entry.id} accessibilityRole="button" onPress={entry.run}
                style={{ padding: 14 }}>
                <Text style={{ color: colors.textPrimary }}>{entry.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </>
      )}
      {category === 'Writing' && <>
      {renderSectionHeader('Writing', 'settings-outline')}
      <View style={[s.section, { backgroundColor: colors.bgSecondary, borderRadius: metrics.panelRadius }]}>
        {renderPicker(
          'Auto-save',
          AUTO_SAVE_OPTIONS,
          settings.autoSaveInterval,
          (val) => updateSettings({ autoSaveInterval: val as number })
        )}
        {renderPicker(
          'Replace with Live Preview',
          LIVE_PREVIEW_OPTIONS,
          settings.livePreviewReplacement,
          value => updateSettings({ livePreviewReplacement: value as LivePreviewReplacement })
        )}
        {renderToggle('Hide metadata in reading view', !!settings.hideReadingMetadata, (val) =>
          updateSettings({ hideReadingMetadata: val })
        )}
        {renderToggle('Word wrap in edit mode', settings.wordWrap, (wordWrap) =>
          updateSettings({ wordWrap })
        )}
        {renderToggle('Spell check', settings.spellCheck, (val) =>
          updateSettings({ spellCheck: val })
        )}
      </View>
      {androidInk && <>
        {renderSectionHeader('Pen and e-ink', 'pencil-outline')}
        <View style={[s.section, { backgroundColor: colors.bgSecondary, borderRadius: metrics.panelRadius }]}>
          {renderPicker('Handwriting language', [...HANDWRITING_LANGUAGES], settings.handwritingLanguage,
            value => void updateSettings({ handwritingLanguage: value as HandwritingLanguage }))}
          {isBoox && <>
            {renderToggle('Optimize note display for BOOX e-ink', settings.booxEink,
              booxEink => void updateSettings({ booxEink }))}
            {renderToggle('Use BOOX low-latency pen', settings.booxPen,
              booxPen => void updateSettings({ booxPen }))}
          </>}
        </View>
      </>}
      </>}

      {category === 'Vault' && vault && (
        <>
          {renderSectionHeader('Start note', 'home-outline')}
          <View style={[s.section, { backgroundColor: colors.bgTertiary, padding: 12, gap: 8 }]}>
            <TextInput
              accessibilityLabel="Start note"
              placeholder="Home.md"
              placeholderTextColor={colors.textMuted}
              value={homeFile}
              onChangeText={setHomeFile}
              autoCapitalize="none"
              autoCorrect={false}
              style={[s.tokenInput, { color: colors.textPrimary, borderColor: colors.border }]}
            />
            <Text style={{ color: colors.textSecondary }}>Enter the path to a Markdown note, or leave blank to start with the file panel.</Text>
            <TouchableOpacity style={[s.modalButton, { backgroundColor: colors.accent }]} onPress={saveHomeFile}>
              <Text style={{ color: colors.bgPrimary, fontWeight: '600' }}>Save start note</Text>
            </TouchableOpacity>
          </View>
        </>
      )}

      {/* Appearance */}
      {category === 'Appearance' && <>
      {renderSectionHeader('Appearance', 'color-palette-outline')}
      <View style={[s.section, { backgroundColor: colors.bgSecondary, borderRadius: metrics.panelRadius }]}>
        {/* Theme Picker */}
        <View style={[s.settingRow, { borderBottomColor: colors.border }]}>
          <Text style={[s.settingLabel, { color: colors.textPrimary }]}>Theme</Text>
        </View>
        <View style={s.themeGrid}>
          {BUILT_IN_THEMES.map(renderThemeCard)}
          {customThemes.map(renderThemeCard)}
        </View>

        {/* Community Themes */}
        <TouchableOpacity
          style={[s.settingRow, { borderBottomColor: colors.border }]}
          onPress={handleBrowseCommunityThemes}
        >
          <Text style={[s.settingLabel, { color: colors.textPrimary }]}>
            Community Themes
          </Text>
          <View style={s.linkRow}>
            <Ionicons
              name={showCommunityThemes ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={colors.textMuted}
            />
          </View>
        </TouchableOpacity>

        {showCommunityThemes && (
          <View style={{ paddingHorizontal: 12, paddingBottom: 12 }}>
            {loadingCommunityThemes ? (
              <View style={{ alignItems: 'center', paddingVertical: 20 }}>
                <ActivityIndicator size="small" color={colors.accent} />
                <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 8 }}>
                  Loading community themes...
                </Text>
              </View>
            ) : communityThemes.length === 0 ? (
              <Text style={{ color: colors.textMuted, fontSize: 13, textAlign: 'center', paddingVertical: 16 }}>
                No community themes available
              </Text>
            ) : (
              communityThemes.map((entry) => {
                const isInstalled = customThemes.some((t) => t.id === `custom-${entry.id}`);
                const isInstalling = installingThemeId === entry.id;
                return (
                  <View
                    key={entry.id}
                    style={[
                      s.communityThemeRow,
                      { borderBottomColor: colors.border },
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[s.communityThemeName, { color: colors.textPrimary }]}>
                        {entry.name}
                      </Text>
                      <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
                        {entry.description}
                      </Text>
                      <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>
                        by {entry.author} · {entry.type}
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={[
                        s.communityThemeInstall,
                        {
                          backgroundColor: isInstalled ? colors.bgSecondary : colors.accent,
                        },
                        isInstalling && { opacity: 0.6 },
                      ]}
                      onPress={() => !isInstalled && !isInstalling && handleInstallTheme(entry)}
                      disabled={isInstalled || isInstalling}
                    >
                      {isInstalling ? (
                        <ActivityIndicator size="small" color={colors.bgPrimary} />
                      ) : (
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '600',
                            color: isInstalled ? colors.textMuted : colors.bgPrimary,
                          }}
                        >
                          {isInstalled ? 'Installed' : 'Install'}
                        </Text>
                      )}
                    </TouchableOpacity>
                  </View>
                );
              })
            )}
          </View>
        )}

        {/* Accent color */}
        <View style={[s.settingRow, { borderBottomColor: colors.border }]}>
          <Text style={[s.settingLabel, { color: colors.textPrimary }]}>
            Accent Color
          </Text>
          <View style={s.colorRow}>
            {Object.entries(AccentColors).map(([name, accentColors]) => {
              const themeType = BUILT_IN_THEMES.find(
                (t) => t.id === settings.theme
              )?.type;
              const dotColor =
                themeType === 'light' ? accentColors.light : accentColors.dark;
              return (
                <TouchableOpacity
                  key={name}
                  style={[
                    s.colorDot,
                    { backgroundColor: dotColor },
                    settings.accentColor === dotColor && {
                      borderWidth: 2,
                      borderColor: colors.textPrimary,
                    },
                  ]}
                  onPress={() => updateSettings({ accentColor: dotColor })}
                >
                  {settings.accentColor === dotColor && (
                    <Ionicons
                      name="checkmark"
                      size={14}
                      color={colors.bgPrimary}
                    />
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {renderSlider(
          'Note text size',
          settings.fontSize,
          MIN_NOTE_FONT_SIZE,
          MAX_NOTE_FONT_SIZE,
          1,
          (v) => `${v}px`,
          (val) => updateSettings({ fontSize: val })
        )}
      </View>

      </>}

      {category === 'Writing' && <>
      {renderSectionHeader('Editor', 'code-slash-outline')}
      <View style={[s.section, { backgroundColor: colors.bgSecondary, borderRadius: metrics.panelRadius }]}>
        {renderSlider(
          'Line height',
          settings.lineHeight,
          1.2,
          2.0,
          0.2,
          (v) => v.toFixed(1),
          (val) => updateSettings({ lineHeight: val })
        )}
        {renderPicker(
          'Tab size',
          TAB_SIZE_OPTIONS.map((sz) => ({ label: String(sz), value: sz })),
          settings.tabSize,
          (val) => updateSettings({ tabSize: val as number })
        )}
      </View>

      </>}

      {category === 'Extensions' && <>
      {renderSectionHeader('Extensions', 'apps-outline')}
      <View style={[s.section, { backgroundColor: colors.bgSecondary, borderRadius: metrics.panelRadius }]}>
        <TouchableOpacity
          style={[s.settingRow, { borderBottomColor: colors.border }]}
          onPress={() => router.push('/snippets')}
        >
          <View style={s.ecosystemRow}>
            <Ionicons name="code-slash-outline" size={20} color={colors.accent} />
            <View style={{ flex: 1 }}>
              <Text style={[s.settingLabel, { color: colors.textPrimary }]}>
                CSS Snippets
              </Text>
              <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
                {snippetCount} snippet{snippetCount !== 1 ? 's' : ''} installed
              </Text>
            </View>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </TouchableOpacity>
        <TouchableOpacity
          style={[s.settingRow, { borderBottomColor: colors.border }]}
          onPress={() => router.push('/plugins')}
        >
          <View style={s.ecosystemRow}>
            <Ionicons name="extension-puzzle-outline" size={20} color={colors.accent} />
            <View style={{ flex: 1 }}>
              <Text style={[s.settingLabel, { color: colors.textPrimary }]}>
                Plugins
              </Text>
              <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
                {pluginCount} installed · {enabledPluginCount} enabled
              </Text>
            </View>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </TouchableOpacity>
      </View>

      </>}

      {category === 'Vault' && <>
      {renderSectionHeader('File panel', 'folder-outline')}
      <View style={[s.section, { backgroundColor: colors.bgSecondary, borderRadius: metrics.panelRadius }]}>
        {renderToggle('Folder navigation with breadcrumbs', settings.fileDrawerBreadcrumbs, fileDrawerBreadcrumbs =>
          updateSettings({ fileDrawerBreadcrumbs })
        )}
        {renderPicker('When opening the file panel', [
          { label: 'Start at top', value: 'top' },
          { label: 'Remember position', value: 'remember' },
          { label: 'Show open file', value: 'current' },
        ], settings.fileDrawerOpening, value => updateSettings({ fileDrawerOpening: value as FileDrawerOpening }))}
      </View>

      {renderSectionHeader('Git Sync', 'git-branch-outline')}
      <View style={[s.section, { backgroundColor: colors.bgSecondary, borderRadius: metrics.panelRadius }]}>
        {vault?.webdav?.url && !vault.gitRemote
          ? <Text style={{ color: colors.textSecondary, padding: 16 }}>Disconnect WebDAV to enable Git sync for this vault.</Text>
          : <NativeGitSettings key={vault?.id} onChooseRepository={() => setShowTokenModal(true)} />}
      </View>

      {/* WebDAV sync */}
      {renderSectionHeader('WebDAV Sync', 'cloud-outline')}
      <View style={[s.section, { backgroundColor: colors.bgSecondary, borderRadius: metrics.panelRadius }]}>
        {vault?.gitRemote && !vault.webdav?.url ? (
          <Text style={{ color: colors.textSecondary, padding: 16 }}>Disconnect Git sync to enable WebDAV for this vault.</Text>
        ) : vault?.webdav?.url ? (
          <>
            <View style={[s.settingRow, { borderBottomColor: colors.border }]}>
              <Text style={[s.settingLabel, { color: colors.textPrimary }]}>Status</Text>
              <View style={s.statusRow}>
                <View style={[s.statusDot, { backgroundColor: colors.green }]} />
                <Text style={{ color: colors.green, fontSize: 14, fontWeight: '500' }}>Connected</Text>
              </View>
            </View>

            <View style={[s.settingRow, { borderBottomColor: colors.border }]}>
              <Text style={{ color: colors.textSecondary, fontSize: 13, flex: 1 }} numberOfLines={2}>
                {vault.webdav.url.replace(/\/+$/, '')}/{vault.webdav.remotePath.replace(/^\/+|\/+$/g, '')} as {vault.webdav.username}
              </Text>
            </View>

            {certificatesSupported && (
              <TouchableOpacity style={[s.settingRow, { borderBottomColor: colors.border, gap: 12 }]} onPress={handleVaultCertificate} disabled={davBusy}>
                <Text style={[s.settingLabel, { color: colors.textPrimary }]}>Client certificate</Text>
                <Text style={{ color: colors.textSecondary, fontSize: 14, flexShrink: 1 }} numberOfLines={1}>
                  {vault.webdav.clientCertificate ?? 'None'}
                </Text>
              </TouchableOpacity>
            )}

            {davLastSync && (
              <View style={[s.settingRow, { borderBottomColor: colors.border }]}>
                <Text style={[s.settingLabel, { color: colors.textPrimary }]}>Last sync</Text>
                <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{davLastSync}</Text>
              </View>
            )}

            {davStatus && (
              <View style={[s.settingRow, { borderBottomColor: colors.border }]}>
                <Text style={{ color: davStatus.includes('failed') || davStatus.includes('could not') ? colors.red : colors.textSecondary, fontSize: 13, flex: 1 }}>
                  {davStatus}
                </Text>
              </View>
            )}

            <View style={[s.settingRow, { borderBottomColor: colors.border, gap: 8 }]}>
              <TouchableOpacity
                style={[s.syncButton, { backgroundColor: colors.accent }, davBusy && { opacity: 0.6 }]}
                onPress={handleWebDavSyncNow}
                disabled={davBusy || !!vault.gitRemote}
              >
                {davBusy ? (
                  <ActivityIndicator size="small" color={colors.bgPrimary} />
                ) : (
                  <Ionicons name="sync" size={18} color={colors.bgPrimary} />
                )}
                <Text style={[s.syncButtonText, { color: colors.bgPrimary }]}>{davBusy ? 'Syncing...' : 'Sync Now'}</Text>
              </TouchableOpacity>
            </View>

            <View style={[s.settingRow, { borderBottomColor: colors.border }]}>
              <Text style={[s.settingLabel, { color: colors.textPrimary }]}>Auto-sync</Text>
              <Text style={{ color: colors.green, fontSize: 13, fontWeight: '500' }}>Every minute</Text>
            </View>

            {vault.gitRemote && (
              <View style={[s.settingRow, { borderBottomColor: colors.border }]}>
                <Text style={{ color: colors.textMuted, fontSize: 12, flex: 1 }}>
                  WebDAV sync is paused for this vault while Git sync is connected.
                </Text>
              </View>
            )}

            <TouchableOpacity style={[s.settingRow, { borderBottomColor: colors.border }]} onPress={handleDisconnectWebDav}>
              <Text style={{ color: colors.red, fontSize: 15, fontWeight: '500' }}>Disconnect WebDAV</Text>
              <Ionicons name="close-circle-outline" size={20} color={colors.red} />
            </TouchableOpacity>
          </>
        ) : (
          <View style={s.gitDisconnected}>
            <Text style={[s.gitDisconnectedText, { color: colors.textMuted }]}>
              Sync this vault with a folder on a WebDAV server: Nextcloud, ownCloud, a NAS, or the same folder the desktop app syncs with.
            </Text>
            <View style={s.customRemoteForm}>
              <Text style={[s.modalHint, { color: colors.textMuted }]}>
                The server address has to start with https://. For Nextcloud it looks like https://cloud.example.com/remote.php/dav/files/your-name, and the password can be an app password. A folder the desktop app encrypted cannot be used yet.
              </Text>
              <TextInput style={[s.tokenInput, { color: colors.textPrimary, backgroundColor: colors.bgSecondary, borderColor: colors.border }]} placeholder="https://cloud.example.com/remote.php/dav/files/you" placeholderTextColor={colors.textMuted} value={davUrl} onChangeText={(text) => { setDavUrl(text); setDavError(null); }} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
              <TextInput style={[s.tokenInput, { color: colors.textPrimary, backgroundColor: colors.bgSecondary, borderColor: colors.border }]} placeholder="Username" placeholderTextColor={colors.textMuted} value={davUser} onChangeText={(text) => { setDavUser(text); setDavError(null); }} autoCapitalize="none" autoCorrect={false} />
              <TextInput style={[s.tokenInput, { color: colors.textPrimary, backgroundColor: colors.bgSecondary, borderColor: colors.border }]} placeholder="Password or app password" placeholderTextColor={colors.textMuted} value={davPassword} onChangeText={(text) => { setDavPassword(text); setDavError(null); }} autoCapitalize="none" autoCorrect={false} secureTextEntry />
              <TextInput style={[s.tokenInput, { color: colors.textPrimary, backgroundColor: colors.bgSecondary, borderColor: colors.border }]} placeholder="Remote folder, for example /Noteriv" placeholderTextColor={colors.textMuted} value={davPath} onChangeText={(text) => { setDavPath(text); setDavError(null); }} autoCapitalize="none" autoCorrect={false} />
              {certificatesSupported && (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <Text style={{ color: colors.textSecondary, fontSize: 14, flex: 1 }} numberOfLines={1}>
                      Client certificate: {davCertificate ?? 'None'}
                    </Text>
                    {davCertificate ? (
                      <TouchableOpacity onPress={() => setDavCertificate(null)} disabled={davBusy}>
                        <Text style={{ color: colors.red, fontSize: 14, fontWeight: '500' }}>Remove</Text>
                      </TouchableOpacity>
                    ) : null}
                    <TouchableOpacity onPress={handlePickFormCertificate} disabled={davBusy}>
                      <Text style={{ color: colors.accent, fontSize: 14, fontWeight: '500' }}>{davCertificate ? 'Change' : 'Choose'}</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={[s.modalHint, { color: colors.textMuted }]}>
                    Only for a server that asks for a client certificate. Install it in the phone&apos;s settings first; most servers need none.
                  </Text>
                </>
              )}
              <TouchableOpacity style={[s.connectButton, { backgroundColor: colors.accent }, (!davUrl.trim() || !davUser.trim() || !davPassword || davBusy) && { opacity: 0.5 }]} onPress={handleSaveWebDav} disabled={!davUrl.trim() || !davUser.trim() || !davPassword || davBusy}>
                <Text style={[s.connectButtonText, { color: colors.bgPrimary }]}>{davBusy ? 'Checking...' : 'Save & Sync'}</Text>
              </TouchableOpacity>
              {davError ? <Text style={[s.modalHint, { color: colors.red }]}>{davError}</Text> : null}
              {davStatus ? <Text style={[s.modalHint, { color: colors.textMuted }]}>{davStatus}</Text> : null}
            </View>
          </View>
        )}
      </View>

      </>}

      {category === 'About' && <>
      {renderSectionHeader('About', 'information-circle-outline')}
      <View style={[s.section, { backgroundColor: colors.bgSecondary, borderRadius: metrics.panelRadius }]}>
        <View style={[s.settingRow, { borderBottomColor: colors.border }]}>
          <Text style={[s.settingLabel, { color: colors.textPrimary }]}>Version</Text>
          <Text style={{ fontSize: 15, color: colors.textSecondary }}>
            {appVersion}
          </Text>
        </View>
        <TouchableOpacity style={[s.settingRow, { borderBottomColor: colors.border }]}>
          <Text style={[s.settingLabel, { color: colors.textPrimary }]}>
            Source Code
          </Text>
          <View style={s.linkRow}>
            <Text style={{ fontSize: 14, color: colors.accent }}>GitHub</Text>
            <Ionicons name="open-outline" size={16} color={colors.accent} />
          </View>
        </TouchableOpacity>
        <TouchableOpacity style={[s.settingRow, { borderBottomColor: colors.border }]}>
          <Text style={[s.settingLabel, { color: colors.textPrimary }]}>
            Report an Issue
          </Text>
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </TouchableOpacity>
      </View>

      {/* Danger Zone */}
      {renderSectionHeader('Danger Zone', 'warning-outline')}
      <View style={[s.section, { backgroundColor: colors.bgSecondary, borderRadius: metrics.panelRadius }]}>
        <TouchableOpacity style={s.resetRow} onPress={handleResetApp}>
          <Ionicons name="trash-outline" size={20} color={colors.red} />
          <View style={{ flex: 1 }}>
            <Text style={[s.resetLabel, { color: colors.red }]}>Reset App</Text>
            <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
              Delete all vaults, settings, and start over
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.red} />
        </TouchableOpacity>
      </View>

      <View style={s.footer}>
        <Text style={[s.footerText, { color: colors.textMuted }]}>Noteriv</Text>
        <Text style={[s.footerSubtext, { color: colors.textMuted }]}>
          A markdown notes app built with care.
        </Text>
      </View>

      </>}

      {/* GitHub connect modal (token + repo picker) */}
      <Modal
        visible={showTokenModal}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setShowTokenModal(false);
          setTokenStep('token');
          setRepos([]);
          setGhUser(null);
          setSelectedRepoUrl(null);
        }}
      >
        <View style={s.modalOverlay}>
          <View style={[s.modalContent, { backgroundColor: colors.bgSecondary }]}>
            {tokenStep === 'token' ? (
              <>
                <Text style={[s.modalTitle, { color: colors.textPrimary }]}>
                  Connect GitHub
                </Text>
                <Text style={[s.modalHint, { color: colors.textMuted }]}>
                  Enter a Personal Access Token with the repo scope.
                </Text>
                <TextInput
                  style={[
                    s.tokenInput,
                    {
                      color: colors.textPrimary,
                      backgroundColor: colors.bgTertiary,
                      borderColor: colors.border,
                    },
                  ]}
                  placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
                  placeholderTextColor={colors.textMuted}
                  value={tokenInput}
                  onChangeText={setTokenInput}
                  autoCapitalize="none"
                  autoCorrect={false}
                  secureTextEntry
                />
                <View style={s.modalButtons}>
                  <TouchableOpacity
                    style={[s.modalButton, { backgroundColor: colors.bgSecondary, borderRadius: metrics.panelRadius }]}
                    onPress={() => {
                      setTokenInput('');
                      setShowTokenModal(false);
                    }}
                  >
                    <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>
                      Cancel
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      s.modalButton,
                      { backgroundColor: colors.accent },
                      (!tokenInput.trim() || validatingToken) && { opacity: 0.5 },
                    ]}
                    onPress={handleValidateToken}
                    disabled={!tokenInput.trim() || validatingToken}
                  >
                    {validatingToken ? (
                      <ActivityIndicator size="small" color={colors.bgPrimary} />
                    ) : (
                      <Text style={{ color: colors.bgPrimary, fontWeight: '600' }}>
                        Connect
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>
              </>
            ) : (
              <>
                <Text style={[s.modalTitle, { color: colors.textPrimary }]}>
                  Pick a Repository
                </Text>
                {ghUser && (
                  <Text style={[s.modalHint, { color: colors.green }]}>
                    Authenticated as @{ghUser}
                  </Text>
                )}
                <FlatList
                  data={repos}
                  keyExtractor={(r) => String(r.id)}
                  style={{ maxHeight: 300, marginBottom: 16 }}
                  renderItem={({ item }) => (
                    <TouchableOpacity
                      style={[
                        s.repoRow,
                        { borderColor: colors.border },
                        selectedRepoUrl === item.clone_url && {
                          borderColor: colors.accent,
                          backgroundColor: colors.accent + '15',
                        },
                      ]}
                      onPress={() => setSelectedRepoUrl(item.clone_url)}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: colors.textPrimary, fontSize: 15, fontWeight: '500' }}>
                          {item.name}
                        </Text>
                        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
                          {item.full_name}
                        </Text>
                      </View>
                      {item.private && (
                        <Text style={{ color: colors.yellow, fontSize: 11 }}>private</Text>
                      )}
                      {selectedRepoUrl === item.clone_url && (
                        <Ionicons name="checkmark-circle" size={20} color={colors.accent} style={{ marginLeft: 8 }} />
                      )}
                    </TouchableOpacity>
                  )}
                  ListEmptyComponent={
                    <Text style={{ color: colors.textMuted, textAlign: 'center', paddingVertical: 20 }}>
                      No repositories found
                    </Text>
                  }
                />
                <View style={s.modalButtons}>
                  <TouchableOpacity
                    style={[s.modalButton, { backgroundColor: colors.bgSecondary, borderRadius: metrics.panelRadius }]}
                    onPress={() => setTokenStep('token')}
                  >
                    <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>
                      Back
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      s.modalButton,
                      { backgroundColor: colors.accent },
                      !selectedRepoUrl && { opacity: 0.5 },
                    ]}
                    onPress={handleSaveTokenAndRepo}
                    disabled={!selectedRepoUrl}
                  >
                    <Text style={{ color: colors.bgPrimary, fontWeight: '600' }}>
                      Connect & Sync
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  categoryList: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, paddingBottom: 8 },
  categoryButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 },
  container: {
    flex: 1,
  },
  contentContainer: {
    paddingBottom: 40,
  },

  // Sections
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 8,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  section: {
    marginHorizontal: 16,
    borderRadius: 12,
    overflow: 'hidden',
  },

  // Setting rows
  settingRow: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  settingLabel: {
    fontSize: 15,
    fontWeight: '500',
  },

  // Picker
  pickerRow: {
    flexDirection: 'row',
    gap: 6,
    flexWrap: 'wrap',
  },
  pickerOption: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  pickerOptionText: {
    fontSize: 13,
    fontWeight: '500',
  },

  // Slider
  sliderHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    width: '100%',
  },
  sliderValue: {
    fontSize: 14,
    fontWeight: '600',
  },
  sliderTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    width: '100%',
    paddingTop: 8,
    justifyContent: 'space-between',
  },
  sliderDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
  },

  // Colors
  colorRow: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
  },
  colorDot: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },

  // Theme grid
  themeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: 12,
    gap: 10,
  },
  themeCard: {
    width: '47%',
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
  },
  themeCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  themeCardName: {
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
    marginRight: 4,
  },
  themeColorBar: {
    flexDirection: 'row',
    gap: 4,
  },
  themeColorDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
  },

  // Links
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },

  // Reset
  resetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  resetLabel: {
    fontSize: 15,
    fontWeight: '600',
  },

  // Footer
  footer: {
    alignItems: 'center',
    paddingVertical: 32,
  },
  footerText: {
    fontSize: 16,
    fontWeight: '600',
  },
  footerSubtext: {
    fontSize: 13,
    marginTop: 4,
  },

  // GitHub section
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  syncButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
    flex: 1,
    justifyContent: 'center',
  },
  syncButtonText: {
    fontSize: 15,
    fontWeight: '600',
  },
  gitDisconnected: {
    padding: 20,
    alignItems: 'center',
    gap: 14,
  },
  gitDisconnectedText: {
    fontSize: 14,
    textAlign: 'center',
  },
  connectButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 10,
  },
  connectButtonText: {
    fontSize: 15,
    fontWeight: '600',
  },
  customRemoteForm: {
    marginTop: 18,
    width: '100%',
    gap: 10,
  },
  providerRow: {
    flexDirection: 'row',
    gap: 8,
  },
  providerOption: {
    flex: 1,
    borderRadius: 8,
    paddingVertical: 9,
    alignItems: 'center',
  },

  // Ecosystem
  ecosystemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },

  // Community themes
  communityThemeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 10,
  },
  communityThemeName: {
    fontSize: 14,
    fontWeight: '600',
  },
  communityThemeInstall: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
    minWidth: 72,
    alignItems: 'center',
  },

  // Repo picker
  repoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderRadius: 10,
    marginBottom: 6,
  },

  // Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalContent: {
    width: '100%',
    borderRadius: 16,
    padding: 24,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 8,
  },
  modalHint: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 16,
  },
  tokenInput: {
    fontSize: 15,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 20,
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 12,
  },
  modalButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
});

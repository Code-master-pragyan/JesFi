import React, { useState, useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, ScrollView } from 'react-native';
import { networkConfig, NetworkMode } from '../config/networkConfig';

interface DevDiagnosticsBannerProps {
  fontsLoaded?: boolean;
  fontError?: Error | null;
  currentUser?: {
    name?: string;
    phone?: string;
    role?: string;
    id?: string;
  } | null;
}

export function DevDiagnosticsBanner({
  fontsLoaded = false,
  fontError = null,
  currentUser = null,
}: DevDiagnosticsBannerProps) {
  const isDevRuntime = typeof __DEV__ === 'undefined' || Boolean(__DEV__);
  const [expanded, setExpanded] = useState(false);
  const [netConfig, setNetConfig] = useState(networkConfig.get());
  const [pinging, setPinging] = useState(false);
  const [testingSocket, setTestingSocket] = useState(false);

  const [healthStatus, setHealthStatus] = useState<{
    tested: boolean;
    ok: boolean;
    httpStatus?: number;
    latencyMs?: number;
    databaseStatus?: string;
    error?: string;
  }>({ tested: false, ok: false });

  const [socketStatus, setSocketStatus] = useState<{
    tested: boolean;
    ok: boolean;
    latencyMs?: number;
    message?: string;
    error?: string;
  }>({ tested: false, ok: false });

  // Subscribe to network config updates
  useEffect(() => {
    if (!isDevRuntime) return;
    const unsubscribe = networkConfig.subscribe((updated) => {
      setNetConfig(updated);
    });
    return unsubscribe;
  }, [isDevRuntime]);

  if (!isDevRuntime) {
    return null;
  }

  const runHttpPing = async () => {
    setPinging(true);
    try {
      const res = await networkConfig.checkHealth(3500);
      setHealthStatus({
        tested: true,
        ok: res.ok,
        httpStatus: res.status,
        latencyMs: res.latencyMs,
        databaseStatus: res.data?.database?.status || (res.data?.ok ? 'connected' : 'unknown'),
        error: res.error,
      });
    } catch (e: any) {
      setHealthStatus({
        tested: true,
        ok: false,
        error: e?.message || 'Failed to reach server',
      });
    } finally {
      setPinging(false);
    }
  };

  const runSocketTest = async () => {
    setTestingSocket(true);
    try {
      const token = (currentUser as any)?.token || undefined;
      const res = await networkConfig.testSocket(token, 3500);
      setSocketStatus({
        tested: true,
        ok: res.ok,
        latencyMs: res.latencyMs,
        message: res.message || (res.ok ? 'Connected' : 'Error'),
        error: res.error,
      });
    } catch (e: any) {
      setSocketStatus({
        tested: true,
        ok: false,
        error: e?.message || 'Socket error',
      });
    } finally {
      setTestingSocket(false);
    }
  };

  const handleSwitchMode = async (mode: NetworkMode) => {
    await networkConfig.setMode(mode);
    setHealthStatus({ tested: false, ok: false });
    setSocketStatus({ tested: false, ok: false });
    // Immediately ping new endpoint
    setTimeout(() => {
      runHttpPing();
    }, 150);
  };

  useEffect(() => {
    // Initial health ping on mount
    runHttpPing();
  }, []);

  const modeLabels: Record<NetworkMode, string> = {
    lan: 'Wi-Fi (LAN)',
    adb: 'USB (ADB Reverse)',
    emulator: 'Emulator (10.0.2.2)',
    manual: 'Manual',
    production: 'Production',
  };

  return (
    <View style={styles.container} pointerEvents="box-none">
      {!expanded ? (
        <TouchableOpacity
          style={[
            styles.pill,
            healthStatus.tested && (healthStatus.ok ? styles.pillSuccess : styles.pillDanger),
          ]}
          onPress={() => setExpanded(true)}
          activeOpacity={0.8}
        >
          <View
            style={[
              styles.indicatorDot,
              { backgroundColor: !healthStatus.tested ? '#F59E0B' : healthStatus.ok ? '#10B981' : '#EF4444' },
            ]}
          />
          <Text style={styles.pillText}>
            DEV [{netConfig.mode.toUpperCase()}]:{' '}
            {healthStatus.tested
              ? healthStatus.ok
                ? `Online (${healthStatus.latencyMs}ms)`
                : 'Offline'
              : 'Checking...'}
          </Text>
          <Text style={styles.pillAction}>▼</Text>
        </TouchableOpacity>
      ) : (
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.row}>
              <View
                style={[
                  styles.indicatorDot,
                  { backgroundColor: !healthStatus.tested ? '#F59E0B' : healthStatus.ok ? '#10B981' : '#EF4444' },
                ]}
              />
              <Text style={styles.cardTitle}>JesFi Customer Diagnostics</Text>
            </View>
            <TouchableOpacity onPress={() => setExpanded(false)} style={styles.closeBtn}>
              <Text style={styles.closeBtnText}>✕</Text>
            </TouchableOpacity>
          </View>

          {/* CONNECTION MODE SELECTOR */}
          <View style={styles.section}>
            <Text style={styles.label}>Connection Mode:</Text>
            <View style={styles.modeRow}>
              {(['lan', 'adb', 'emulator'] as NetworkMode[]).map((m) => {
                const isActive = netConfig.mode === m;
                return (
                  <TouchableOpacity
                    key={m}
                    style={[styles.modeBtn, isActive && styles.modeBtnActive]}
                    onPress={() => handleSwitchMode(m)}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.modeBtnText, isActive && styles.modeBtnTextActive]}>
                      {m === 'lan' ? 'Wi-Fi' : m === 'adb' ? 'USB (ADB)' : 'Emulator'}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.label}>Backend Root:</Text>
            <Text style={styles.codeText} numberOfLines={1} ellipsizeMode="middle">
              {netConfig.serverRootUrl} (Port {netConfig.port})
            </Text>
          </View>

          <View style={styles.section}>
            <Text style={styles.label}>Socket.IO URL:</Text>
            <Text style={styles.codeText} numberOfLines={1} ellipsizeMode="middle">
              {netConfig.socketUrl}
            </Text>
          </View>

          {/* HTTP CONNECTIVITY */}
          <View style={styles.rowBetween}>
            <Text style={styles.label}>HTTP API:</Text>
            <View style={styles.row}>
              <Text
                style={[
                  styles.statusText,
                  { color: healthStatus.tested ? (healthStatus.ok ? '#10B981' : '#EF4444') : '#F59E0B' },
                ]}
              >
                {pinging
                  ? 'Testing...'
                  : healthStatus.tested
                  ? healthStatus.ok
                    ? `200 OK (${healthStatus.latencyMs}ms)`
                    : `Unreachable (${healthStatus.error || 'Network error'})`
                  : 'Pending'}
              </Text>
              <TouchableOpacity
                style={styles.actionBtn}
                onPress={runHttpPing}
                disabled={pinging}
                activeOpacity={0.7}
              >
                {pinging ? (
                  <ActivityIndicator size="small" color="#171717" />
                ) : (
                  <Text style={styles.actionBtnText}>Ping</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>

          {/* SOCKET.IO CONNECTIVITY */}
          <View style={styles.rowBetween}>
            <Text style={styles.label}>Socket.IO:</Text>
            <View style={styles.row}>
              <Text
                style={[
                  styles.statusText,
                  { color: socketStatus.tested ? (socketStatus.ok ? '#10B981' : '#EF4444') : '#9CA3AF' },
                ]}
              >
                {testingSocket
                  ? 'Testing...'
                  : socketStatus.tested
                  ? socketStatus.ok
                    ? `${socketStatus.message || 'Connected'} (${socketStatus.latencyMs}ms)`
                    : `Failed (${socketStatus.error || 'Unreachable'})`
                  : 'Untested'}
              </Text>
              <TouchableOpacity
                style={styles.actionBtn}
                onPress={runSocketTest}
                disabled={testingSocket}
                activeOpacity={0.7}
              >
                {testingSocket ? (
                  <ActivityIndicator size="small" color="#171717" />
                ) : (
                  <Text style={styles.actionBtnText}>Test</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>

          {/* ACTIONABLE TROUBLESHOOTING TIP */}
          {!healthStatus.ok && healthStatus.tested && (
            <View style={styles.tipBox}>
              <Text style={styles.tipTitle}>⚠️ Connectivity Diagnosis:</Text>
              {netConfig.mode === 'lan' ? (
                <Text style={styles.tipText}>
                  • Phone and PC must be on the EXACT same Wi-Fi subnet.{'\n'}
                  • If Phone is on 192.168.0.x and PC is on 192.168.1.x, packets are blocked!{'\n'}
                  • Tap [USB (ADB)] above for rock-solid USB testing!
                </Text>
              ) : netConfig.mode === 'adb' ? (
                <Text style={styles.tipText}>
                  • Ensure phone is plugged in via USB with USB Debugging ON.{'\n'}
                  • Run on PC: <Text style={styles.tipCode}>adb reverse tcp:5000 tcp:5000{'\n'}</Text>
                  • Ensure backend is running with: <Text style={styles.tipCode}>npm start</Text>
                </Text>
              ) : (
                <Text style={styles.tipText}>
                  • Note: Emulator mode (10.0.2.2) is ONLY for Android Studio Emulator!{'\n'}
                  • On your physical phone, use [USB (ADB)] or [Wi-Fi].
                </Text>
              )}
            </View>
          )}

          {/* DATABASE & AUTH STATUS */}
          <View style={styles.rowBetween}>
            <Text style={styles.label}>MongoDB:</Text>
            <Text
              style={[
                styles.statusText,
                { color: healthStatus.databaseStatus === 'connected' ? '#10B981' : '#F59E0B' },
              ]}
            >
              {healthStatus.databaseStatus || 'Waiting for Ping'}
            </Text>
          </View>

          <View style={styles.rowBetween}>
            <Text style={styles.label}>Auth Session:</Text>
            <Text style={styles.statusText}>
              {currentUser ? `${currentUser.name || 'User'} (${currentUser.phone || currentUser.role})` : 'Guest / Logged Out'}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 48,
    right: 12,
    zIndex: 99999,
    elevation: 99999,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(23, 23, 23, 0.94)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
  },
  pillSuccess: {
    borderWidth: 1,
    borderColor: '#10B981',
  },
  pillDanger: {
    borderWidth: 1,
    borderColor: '#EF4444',
  },
  indicatorDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  pillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '600',
    marginRight: 4,
  },
  pillAction: {
    color: '#FFE500',
    fontSize: 9,
  },
  card: {
    width: 320,
    backgroundColor: '#1E1E1E',
    borderRadius: 12,
    padding: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    borderWidth: 1,
    borderColor: '#333333',
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#2D2D2D',
    paddingBottom: 8,
    marginBottom: 8,
  },
  cardTitle: {
    color: '#FFE500',
    fontSize: 13,
    fontWeight: '700',
  },
  closeBtn: {
    padding: 2,
  },
  closeBtnText: {
    color: '#9CA3AF',
    fontSize: 14,
    fontWeight: '700',
  },
  section: {
    marginBottom: 6,
  },
  modeRow: {
    flexDirection: 'row',
    marginTop: 4,
    gap: 6,
  },
  modeBtn: {
    flex: 1,
    backgroundColor: '#2A2A2A',
    paddingVertical: 5,
    paddingHorizontal: 6,
    borderRadius: 6,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#3D3D3D',
  },
  modeBtnActive: {
    backgroundColor: '#FFE500',
    borderColor: '#FFE500',
  },
  modeBtnText: {
    color: '#D1D5DB',
    fontSize: 10,
    fontWeight: '600',
  },
  modeBtnTextActive: {
    color: '#171717',
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  label: {
    color: '#9CA3AF',
    fontSize: 11,
    fontWeight: '500',
  },
  codeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontFamily: 'monospace',
    marginTop: 2,
    backgroundColor: '#121212',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 4,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '600',
  },
  actionBtn: {
    backgroundColor: '#FFE500',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
    marginLeft: 8,
  },
  actionBtnText: {
    color: '#171717',
    fontSize: 10,
    fontWeight: '700',
  },
  tipBox: {
    backgroundColor: '#2D2000',
    borderLeftWidth: 3,
    borderLeftColor: '#FFE500',
    padding: 7,
    borderRadius: 4,
    marginVertical: 6,
  },
  tipTitle: {
    color: '#FEF08A',
    fontSize: 10,
    fontWeight: '700',
    marginBottom: 2,
  },
  tipText: {
    color: '#E5E7EB',
    fontSize: 10,
    lineHeight: 14,
  },
  tipCode: {
    color: '#FFE500',
    fontFamily: 'monospace',
  },
});

export default DevDiagnosticsBanner;

import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  shopkeeperService,
  ShopkeeperShopInfo,
  ShopkeeperUserInfo
} from '../services/shopkeeperService';

export interface ProfileScreenProps {
  token: string;
  user: ShopkeeperUserInfo;
  shop: ShopkeeperShopInfo;
  onBack: () => void;
  onShopStatusChange?: (isAcceptingOrders: boolean) => void;
  onLogout: () => void;
}

export const ProfileScreen: React.FC<ProfileScreenProps> = ({
  token,
  user,
  shop,
  onBack,
  onShopStatusChange,
  onLogout
}) => {
  const insets = useSafeAreaInsets();
  const [confirmModal, setConfirmModal] = useState<'logout' | 'delete' | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [togglingStore, setTogglingStore] = useState(false);
  const [statusError, setStatusError] = useState('');
  const [errorText, setErrorText] = useState('');

  const isStoreOpen = shop?.isAcceptingOrders !== false;

  const handleToggleStoreStatus = async () => {
    if (togglingStore) return;
    const nextOpen = !isStoreOpen;
    setTogglingStore(true);
    setStatusError('');
    try {
      const updated = await shopkeeperService.updateShopStatus(nextOpen, token);
      if (onShopStatusChange) {
        onShopStatusChange(updated.isAcceptingOrders);
      }
    } catch (err: any) {
      setStatusError(err?.message || 'Unable to update store status right now.');
    } finally {
      setTogglingStore(false);
    }
  };

  const topPad = Math.max(insets.top, Platform.OS === 'android' ? 12 : 8);

  const handleConfirmDelete = async () => {
    setDeleting(true);
    setErrorText('');
    try {
      await shopkeeperService.deleteAccount(token);
      setConfirmModal(null);
      onLogout();
    } catch (err: any) {
      setErrorText(err?.message || 'Unable to delete account right now.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <View style={styles.root}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFE500" />

      {/* Header */}
      <View style={[styles.header, { paddingTop: topPad + 8 }]}>
        <TouchableOpacity onPress={onBack} style={styles.backBtn} activeOpacity={0.8}>
          <Ionicons name="arrow-back" size={20} color="#171717" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Profile &amp; Account</Text>
        <View style={{ width: 38 }} />
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 24) + 24 }
        ]}
      >
        {/* Identity Card */}
        <View style={styles.identityCard}>
          <View style={styles.avatarCircle}>
            <Ionicons name="storefront-outline" size={30} color="#171717" />
          </View>
          <Text style={styles.userName}>{shop?.shopkeeperName || user?.name || 'Shopkeeper'}</Text>
          <View style={styles.rolePill}>
            <Text style={styles.rolePillText}>SHOPKEEPER PARTNER</Text>
          </View>
        </View>

        {/* Store Open / Close Control */}
        <View style={styles.storeStatusCard}>
          <View style={styles.storeStatusRow}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <View style={styles.storeStatusBadgeRow}>
                <View
                  style={[
                    styles.storeStatusDot,
                    { backgroundColor: isStoreOpen ? '#16A34A' : '#DC2626' }
                  ]}
                />
                <Text
                  style={[
                    styles.storeStatusBadgeText,
                    { color: isStoreOpen ? '#15803D' : '#B91C1C' }
                  ]}
                >
                  {isStoreOpen ? 'STORE OPEN' : 'STORE CLOSED'}
                </Text>
              </View>
              <Text style={styles.storeStatusSub}>
                {isStoreOpen
                  ? 'Your store is currently visible and accepting customer orders.'
                  : 'Your store is temporarily closed. Customers cannot place new orders.'}
              </Text>
            </View>
            <TouchableOpacity
              activeOpacity={0.85}
              disabled={togglingStore}
              onPress={handleToggleStoreStatus}
              style={[
                styles.storeToggleBtn,
                isStoreOpen ? styles.storeToggleBtnClose : styles.storeToggleBtnOpen,
                togglingStore && { opacity: 0.7 }
              ]}
            >
              {togglingStore ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Ionicons
                    name={isStoreOpen ? 'lock-closed-outline' : 'lock-open-outline'}
                    size={16}
                    color="#FFFFFF"
                  />
                  <Text style={styles.storeToggleBtnText}>
                    {isStoreOpen ? 'Close Store' : 'Open Store'}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
          {Boolean(statusError) && <Text style={styles.storeStatusError}>{statusError}</Text>}
        </View>

        {/* Personal Details */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>Shopkeeper Details</Text>
          <View style={styles.infoRow}>
            <Ionicons name="person-outline" size={16} color="#6B7280" />
            <View style={styles.infoTextWrap}>
              <Text style={styles.infoLabel}>Name</Text>
              <Text style={styles.infoValue}>{shop?.shopkeeperName || user?.name || '—'}</Text>
            </View>
          </View>
          <View style={styles.divider} />
          <View style={styles.infoRow}>
            <Ionicons name="call-outline" size={16} color="#6B7280" />
            <View style={styles.infoTextWrap}>
              <Text style={styles.infoLabel}>Phone Number</Text>
              <Text style={styles.infoValue}>{user?.phone || shop?.shopkeeperPhone || '—'}</Text>
            </View>
          </View>
          {Boolean(shop?.shopkeeperEmail || user?.email) && (
            <>
              <View style={styles.divider} />
              <View style={styles.infoRow}>
                <Ionicons name="mail-outline" size={16} color="#6B7280" />
                <View style={styles.infoTextWrap}>
                  <Text style={styles.infoLabel}>Email</Text>
                  <Text style={styles.infoValue}>{shop?.shopkeeperEmail || user?.email}</Text>
                </View>
              </View>
            </>
          )}
        </View>

        {/* Linked Store Details */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>Assigned Shop</Text>
          <View style={styles.infoRow}>
            <Ionicons name="business-outline" size={16} color="#6B7280" />
            <View style={styles.infoTextWrap}>
              <Text style={styles.infoLabel}>Shop Name</Text>
              <Text style={styles.infoValue}>{shop?.name || '—'}</Text>
            </View>
          </View>
          {Boolean(shop?.category) && (
            <>
              <View style={styles.divider} />
              <View style={styles.infoRow}>
                <Ionicons name="pricetag-outline" size={16} color="#6B7280" />
                <View style={styles.infoTextWrap}>
                  <Text style={styles.infoLabel}>Category</Text>
                  <Text style={styles.infoValue}>{shop.category}</Text>
                </View>
              </View>
            </>
          )}
          {Boolean(shop?.town?.name) && (
            <>
              <View style={styles.divider} />
              <View style={styles.infoRow}>
                <Ionicons name="location-outline" size={16} color="#6B7280" />
                <View style={styles.infoTextWrap}>
                  <Text style={styles.infoLabel}>Town</Text>
                  <Text style={styles.infoValue}>
                    {shop.town?.name}
                    {shop.town?.district ? `, ${shop.town.district}` : ''}
                  </Text>
                </View>
              </View>
            </>
          )}
          {Boolean(shop?.address) && (
            <>
              <View style={styles.divider} />
              <View style={styles.infoRow}>
                <Ionicons name="map-outline" size={16} color="#6B7280" />
                <View style={styles.infoTextWrap}>
                  <Text style={styles.infoLabel}>Address</Text>
                  <Text style={styles.infoValue}>{shop.address}</Text>
                </View>
              </View>
            </>
          )}
        </View>

        {/* Account Actions */}
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => {
            setErrorText('');
            setConfirmModal('logout');
          }}
          style={styles.logoutCardBtn}
        >
          <Ionicons name="log-out-outline" size={20} color="#171717" />
          <Text style={styles.logoutCardText}>Log Out</Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => {
            setErrorText('');
            setConfirmModal('delete');
          }}
          style={styles.deleteCardBtn}
        >
          <Ionicons name="trash-outline" size={20} color="#DC2626" />
          <Text style={styles.deleteCardText}>Delete Account</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* Confirmation Modal */}
      <Modal
        visible={Boolean(confirmModal)}
        transparent
        animationType="fade"
        onRequestClose={() => !deleting && setConfirmModal(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View
              style={[
                styles.modalIconCircle,
                confirmModal === 'delete' && { backgroundColor: '#FEE2E2' }
              ]}
            >
              <Ionicons
                name={confirmModal === 'delete' ? 'trash-outline' : 'log-out-outline'}
                size={26}
                color={confirmModal === 'delete' ? '#DC2626' : '#171717'}
              />
            </View>
            <Text style={styles.modalTitle}>
              {confirmModal === 'delete' ? 'Delete Shopkeeper Account?' : 'Log Out of JesFi?'}
            </Text>
            <Text style={styles.modalMessage}>
              {confirmModal === 'delete'
                ? 'This will permanently deactivate your shopkeeper login and remove your personal details. Historical shop order records will be preserved for accounting.'
                : 'You will stop receiving live order alerts on this device until you sign in again.'}
            </Text>

            {Boolean(errorText) && <Text style={styles.modalError}>{errorText}</Text>}

            <View style={styles.modalBtns}>
              <TouchableOpacity
                disabled={deleting}
                onPress={() => setConfirmModal(null)}
                style={styles.modalCancelBtn}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={deleting}
                onPress={() => {
                  if (confirmModal === 'logout') {
                    setConfirmModal(null);
                    onLogout();
                  } else {
                    handleConfirmDelete();
                  }
                }}
                style={[
                  styles.modalConfirmBtn,
                  confirmModal === 'delete' && { backgroundColor: '#DC2626' }
                ]}
              >
                {deleting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text
                    style={[
                      styles.modalConfirmText,
                      confirmModal === 'delete' && { color: '#FFFFFF' }
                    ]}
                  >
                    {confirmModal === 'delete' ? 'Delete' : 'Log Out'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F3F4F6' },
  header: {
    backgroundColor: '#FFE500',
    paddingHorizontal: 16,
    paddingBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.85)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  headerTitle: { fontSize: 17, fontWeight: '900', color: '#171717' },
  content: { padding: 14, gap: 12 },
  identityCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 20,
    alignItems: 'center'
  },
  avatarCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#FFF5B8',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10
  },
  userName: { fontSize: 19, fontWeight: '900', color: '#171717' },
  rolePill: {
    marginTop: 6,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999
  },
  rolePillText: { fontSize: 10.5, fontWeight: '800', color: '#92400E', letterSpacing: 0.4 },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#6B7280',
    textTransform: 'uppercase',
    marginBottom: 10,
    letterSpacing: 0.4
  },
  infoRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 6 },
  infoTextWrap: { flex: 1 },
  infoLabel: { fontSize: 11, fontWeight: '600', color: '#6B7280' },
  infoValue: { fontSize: 14, fontWeight: '700', color: '#171717', marginTop: 1 },
  divider: { height: 1, backgroundColor: '#F3F4F6', marginVertical: 4 },
  logoutCardBtn: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  logoutCardText: { fontSize: 14.5, fontWeight: '800', color: '#171717' },
  deleteCardBtn: {
    backgroundColor: '#FEF2F2',
    borderRadius: 14,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: '#FECACA'
  },
  deleteCardText: { fontSize: 14.5, fontWeight: '800', color: '#DC2626' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24
  },
  modalCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 20,
    alignItems: 'center'
  },
  modalIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#FFF5B8',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12
  },
  modalTitle: { fontSize: 17.5, fontWeight: '900', color: '#171717', textAlign: 'center', marginBottom: 6 },
  modalMessage: { fontSize: 13, color: '#4B5563', textAlign: 'center', lineHeight: 19, marginBottom: 16 },
  modalError: { fontSize: 12, fontWeight: '700', color: '#DC2626', textAlign: 'center', marginBottom: 10 },
  modalBtns: { flexDirection: 'row', gap: 10, width: '100%' },
  modalCancelBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center'
  },
  modalCancelText: { fontSize: 13.5, fontWeight: '700', color: '#374151' },
  modalConfirmBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#FFE500',
    alignItems: 'center',
    justifyContent: 'center'
  },
  modalConfirmText: { fontSize: 13.5, fontWeight: '800', color: '#171717' },
  storeStatusCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16
  },
  storeStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  storeStatusBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4
  },
  storeStatusDot: {
    width: 9,
    height: 9,
    borderRadius: 5
  },
  storeStatusBadgeText: {
    fontSize: 12.5,
    fontWeight: '900',
    letterSpacing: 0.5
  },
  storeStatusSub: {
    fontSize: 12,
    color: '#6B7280',
    lineHeight: 17
  },
  storeToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 12,
    minWidth: 118
  },
  storeToggleBtnClose: {
    backgroundColor: '#DC2626'
  },
  storeToggleBtnOpen: {
    backgroundColor: '#16A34A'
  },
  storeToggleBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800'
  },
  storeStatusError: {
    marginTop: 8,
    fontSize: 12,
    fontWeight: '700',
    color: '#DC2626'
  }
});

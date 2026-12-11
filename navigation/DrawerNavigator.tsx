import React from 'react';
import { View, ActivityIndicator } from 'react-native';
import { createDrawerNavigator } from '@react-navigation/drawer';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useAuth } from '../context/AuthContext';
import { ChatProvider } from '../context/ChatContext';
import CustomDrawerContent from './CustomDrawerContent';
import { TabsProvider, useTabsActions } from './tabs/TabsContext';
import { TabletShell } from './tabs/TabletTabBar';
import { TabScreenLayout } from './tabs/TabScreenLayout';
import LoginScreen from '../components/LoginScreen';
import MainScreen from '../components/MainScreen';
import BarangListScreen from '../screens/barang/BarangListScreen';
import BarangEditScreenBase from '../screens/barang/BarangEditScreen';
import KartustokScreenBase from '../screens/barang/KartustokScreen';
import StockDetailsScreenBase from '../screens/barang/StockDetailsScreen';
import BulkBarcodeScreenBase from '../screens/barang/BulkBarcodeScreen';
import NewOnlineScreen from '../screens/barang/NewOnlineScreen';
import POSKasirScreen from '../screens/pos/POSKasirScreen';
import OrdersListScreen from '../screens/orders/OrdersListScreen';
import PesananV2Screen from '../screens/ecommerce/PesananV2Screen';
import DashboardScreen from '../screens/master/Dashboard/DashboardScreen';
import WidgetDetailScreen from '../screens/master/Dashboard/WidgetDetailScreen';
import BelumBindScreen from '../screens/master/Dashboard/BelumBindScreen';
import OrderDetailScreen from '../screens/orders/OrderDetailScreen';
import LabelPreviewScreenBase from '../screens/orders/LabelPreviewScreen';
import ScanOutScreen from '../screens/scanout/ScanOutScreen';
import ScanInScreen from '../screens/scanin/ScanInScreen';
import ScanSearchScreen from '../screens/scanout/ScanSearchScreen';
import UserListScreen from '../screens/user/UserListScreen';
import UserEditScreenBase from '../screens/user/UserEditScreen';
import BundlingListScreen from '../screens/bundling/BundlingListScreen';
import BundlingEditScreenBase from '../screens/bundling/BundlingEditScreen';
import StokOpnameScreen from '../screens/stokopname/StokOpnameScreen';
import Settingscreen from '../screens/Settingscreen';
import UpdateLogScreen from '../screens/UpdateLogScreen';
import WaKontakScreen from '../screens/WaKontakScreen';
import ManageSubscriptionScreen from '../screens/subscription/ManageSubscriptionScreen';
import MySubscriptionScreen from '../screens/subscription/MySubscriptionScreen';

// MASTER Section Imports
import SupplierListScreen from '../screens/supplier/SupplierListScreen';
import SupplierEditScreenBase from '../screens/supplier/SupplierEditScreen';
import CustomerListScreen from '../screens/customer/CustomerListScreen';
import CustomerEditScreenBase from '../screens/customer/CustomerEditScreen';
import SatuanListScreen from '../screens/master/SatuanListScreen';
import BaganAkunListScreen from '../screens/master/BaganAkunListScreen';
import UploadScreen from '../screens/master/UploadScreen';
import ImportBarangScreen from '../screens/master/ImportBarangScreen';
import WarehouseListScreen from '../screens/master/WarehouseListScreen';
import WarehouseItemsScreen from '../screens/master/warehouse/WarehouseItemsScreen';
import WarehouseKartuStokScreen from '../screens/master/warehouse/WarehouseKartuStokScreen';
import KaryawanListScreen from '../screens/master/karyawan/KaryawanListScreen';
import KaryawanEditScreen from '../screens/master/karyawan/KaryawanEditScreen';

// TRANSAKSI Section - Absensi & Bayar Gaji
import AbsensiScreen from '../screens/transaksi/absensi/AbsensiScreen';
import BayarGajiScreen from '../screens/transaksi/bayar_gaji/BayarGajiScreen';
import HutangPiutangScreen from '../screens/transaksi/hutang_piutang/HutangPiutangScreen';
import KonversiValasScreen from '../screens/transaksi/konversi_valas/KonversiValasScreen';

// TRANSAKSI Section - Pembelian
import PembelianTambahScreen from '../screens/transaksi/pembelian/PembelianTambahScreen';
import PembelianSearchScreen from '../screens/transaksi/pembelian/PembelianSearchScreen';
import PembelianRincianScreen from '../screens/transaksi/pembelian/PembelianRincianScreen';
import PembelianPelunasanScreen from '../screens/transaksi/pembelian/PembelianPelunasanScreen';
import PembelianReturScreen from '../screens/transaksi/pembelian/PembelianReturScreen';
import PembelianDPBeliScreen from '../screens/transaksi/pembelian/PembelianDPBeliScreen';
import PembelianHutangScreen from '../screens/transaksi/pembelian/PembelianHutangScreen';
import PreOrderScreen from '../screens/transaksi/PreOrderScreen';

// TRANSAKSI Section - Penjualan
import PenjualanTambahScreen from '../screens/transaksi/penjualan/PenjualanTambahScreen';
import PenjualanSearchScreen from '../screens/transaksi/penjualan/PenjualanSearchScreen';
import PenjualanRincianScreen from '../screens/transaksi/penjualan/PenjualanRincianScreen';
import PenjualanPelunasanScreen from '../screens/transaksi/penjualan/PenjualanPelunasanScreen';
import PenjualanPiutangScreen from '../screens/transaksi/penjualan/PenjualanPiutangScreen';
import PenjualanReturScreen from '../screens/transaksi/penjualan/PenjualanReturScreen';

// TRANSAKSI Section - Jurnal
import JurnalTambahScreen from '../screens/transaksi/jurnal/JurnalTambahScreen';
import JurnalSearchScreen from '../screens/transaksi/jurnal/JurnalSearchScreen';
import JurnalRincianScreen from '../screens/transaksi/jurnal/JurnalRincianScreen';
import JurnalBiayaScreen from '../screens/transaksi/jurnal/JurnalBiayaScreen';

// TRANSAKSI Section - Others
import MutasiAkunScreen from '../screens/transaksi/MutasiAkunScreen';
import PesanBarangScreen from '../screens/transaksi/PesanBarangScreen';

// ECOMMERCE Section
import DiskonScreen from '../screens/ecommerce/Diskon/DiskonScreen';
import IklanShopeeScreen from '../screens/ecommerce/IklanShopeeScreen';
import EcommerceChatScreen from '../screens/ecommerce/EcommerceChatScreen';
import WhatsAppChatScreen from '../screens/ecommerce/whatsapp/WhatsAppChatScreen';
import WhatsAppChatDetailScreen from '../screens/ecommerce/whatsapp/WhatsAppChatDetailScreen';
import EcommerceChatDetailScreenBase from '../screens/ecommerce/EcommerceChatDetailScreen';
import NotifikasiScreen from '../screens/ecommerce/NotifikasiScreen';
import PenarikanScreen from '../screens/ecommerce/PenarikanScreen';
import ReturOnlineScreen from '../screens/ecommerce/ReturOnlineScreen';
import BookingOrdersScreen from '../screens/ecommerce/BookingOrdersScreen';
import IntegrationScreen from '../screens/ecommerce/IntegrationScreen';
import EcommerceToolsProductScreen from '../screens/ecommerce/tools/EcommerceToolsProductScreen';
import NaikkanProdukScreen from '../screens/ecommerce/NaikkanProdukScreen';
import BoostProdukScreen from '../screens/ecommerce/BoostProdukScreen';
import ProsesOtomatisScreen from '../screens/ecommerce/ProsesOtomatisScreen';
import ProsesOtomatisConfigScreen from '../screens/ecommerce/ProsesOtomatisConfigScreen';
import PackScreen from '../screens/ecommerce/Pack/PackScreen';
import KesehatanTokoScreen from '../screens/ecommerce/KesehatanTokoScreen';
import UrutanHargaScreen from '../screens/ecommerce/tools/UrutanHargaScreen';
import FlashSaleScreen from '../screens/ecommerce/FlashSale/FlashSaleScreen';
import CreateFlashSaleScreen from '../screens/ecommerce/FlashSale/CreateFlashSaleScreen';

// LAPORAN Section
import NeracaScreen from '../screens/laporan/NeracaScreen';
import LabaRugiScreen from '../screens/laporan/LabaRugiScreen';
import LabaMarketplaceScreen from '../screens/laporan/LabaMarketplaceScreen';
import LaporanBarangScreen from '../screens/laporan/LaporanBarangScreen';
import IklanScreen from '../screens/laporan/IklanScreen';
import PerangkatListScreen from '../screens/perangkat/PerangkatListScreen';
import PerangkatConfigScreen from '../screens/perangkat/PerangkatConfigScreen';
import AIAssistScreen from '../screens/ai/AIAssistScreen';

import withTopSafeArea from '../components/withTopSafeArea';

// Layar tanpa header/SafeAreaView sendiri: beri jarak atas safe area agar tidak tertimpa status bar iPhone
const BarangEditScreen = withTopSafeArea(BarangEditScreenBase);
const KartustokScreen = withTopSafeArea(KartustokScreenBase);
const StockDetailsScreen = withTopSafeArea(StockDetailsScreenBase);
const BulkBarcodeScreen = withTopSafeArea(BulkBarcodeScreenBase);
const LabelPreviewScreen = withTopSafeArea(LabelPreviewScreenBase);
const UserEditScreen = withTopSafeArea(UserEditScreenBase);
const BundlingEditScreen = withTopSafeArea(BundlingEditScreenBase);
const SupplierEditScreen = withTopSafeArea(SupplierEditScreenBase);
const CustomerEditScreen = withTopSafeArea(CustomerEditScreenBase);
const EcommerceChatDetailScreen = withTopSafeArea(EcommerceChatDetailScreenBase);

const Drawer = createDrawerNavigator();
const AuthStack = createNativeStackNavigator();

// Create Stack Navigators for list→detail screen groups
const BarangStack = createNativeStackNavigator();
const SupplierStack = createNativeStackNavigator();
const CustomerStack = createNativeStackNavigator();
const KaryawanStack = createNativeStackNavigator();
const UserStack = createNativeStackNavigator();
const BundlingStack = createNativeStackNavigator();
const WarehouseStack = createNativeStackNavigator();
const OrdersStack = createNativeStackNavigator();
const PesananV2Stack = createNativeStackNavigator();
// Penarikan punya stack sendiri agar tombol "Lihat barang & HPP" bisa membuka Detail Pesanan dan kembali ke Penarikan
const PenarikanStack = createNativeStackNavigator();
const DashboardStack = createNativeStackNavigator();
const EcommerceChatStack = createNativeStackNavigator();
const WhatsAppChatStack = createNativeStackNavigator();
const NaikkanProdukStack = createNativeStackNavigator();
const ProsesOtomatisStack = createNativeStackNavigator();
const FlashSaleStack = createNativeStackNavigator();
const PerangkatStack = createNativeStackNavigator();
const PembelianStack = createNativeStackNavigator();
const PenjualanStack = createNativeStackNavigator();
const JurnalStack = createNativeStackNavigator();
const PreOrderStack = createNativeStackNavigator();

const ScanSearchStack = createNativeStackNavigator();

const LoadingScreen = () => (
  <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1F2937' }}>
    <ActivityIndicator size="large" color="#f59e0b" />
  </View>
);

// Stack Navigator Components
const BarangStackScreen = () => (
  <BarangStack.Navigator
    screenOptions={{
      headerShown: false,
    }}
  >
    <BarangStack.Screen name="BarangListMain" component={BarangListScreen} />
    <BarangStack.Screen name="BarangEdit" component={BarangEditScreen} />
    <BarangStack.Screen name="Kartustok" component={KartustokScreen} />
    <BarangStack.Screen name="StockDetails" component={StockDetailsScreen} />
    <BarangStack.Screen name="BulkBarcode" component={BulkBarcodeScreen} />
    <BarangStack.Screen name="NewOnline" component={NewOnlineScreen} />
  </BarangStack.Navigator>
);

const SupplierStackScreen = () => (
  <SupplierStack.Navigator
    screenOptions={{
      headerShown: false,
    }}
  >
    <SupplierStack.Screen name="SupplierListMain" component={SupplierListScreen} />
    <SupplierStack.Screen name="SupplierEdit" component={SupplierEditScreen} />
  </SupplierStack.Navigator>
);

const CustomerStackScreen = () => (
  <CustomerStack.Navigator
    screenOptions={{
      headerShown: false,
    }}
  >
    <CustomerStack.Screen name="CustomerListMain" component={CustomerListScreen} />
    <CustomerStack.Screen name="CustomerEdit" component={CustomerEditScreen} />
  </CustomerStack.Navigator>
);

const KaryawanStackScreen = () => (
  <KaryawanStack.Navigator
    screenOptions={{
      headerShown: false,
    }}
  >
    <KaryawanStack.Screen name="KaryawanListMain" component={KaryawanListScreen} />
    <KaryawanStack.Screen
      name="KaryawanEdit"
      component={KaryawanEditScreen}
      options={{
        headerShown: true,
        headerStyle: { backgroundColor: '#f59e0b' },
        headerTintColor: '#fff',
        headerTitleStyle: { fontWeight: '600' },
        title: 'Karyawan',
      }}
    />
  </KaryawanStack.Navigator>
);

const UserStackScreen = () => (
  <UserStack.Navigator
    screenOptions={{
      headerShown: false,
    }}
  >
    <UserStack.Screen name="UserListMain" component={UserListScreen} />
    <UserStack.Screen name="UserEdit" component={UserEditScreen} />
  </UserStack.Navigator>
);

const BundlingStackScreen = () => (
  <BundlingStack.Navigator
    screenOptions={{
      headerShown: false,
    }}
  >
    <BundlingStack.Screen name="BundlingListMain" component={BundlingListScreen} />
    <BundlingStack.Screen name="BundlingEdit" component={BundlingEditScreen} />
  </BundlingStack.Navigator>
);

const WarehouseStackScreen = () => (
  <WarehouseStack.Navigator
    screenOptions={{
      headerShown: false,
    }}
  >
    <WarehouseStack.Screen name="WarehouseListMain" component={WarehouseListScreen} />
    <WarehouseStack.Screen name="WarehouseItems" component={WarehouseItemsScreen} />
    <WarehouseStack.Screen name="WarehouseKartuStok" component={WarehouseKartuStokScreen} />
  </WarehouseStack.Navigator>
);

const OrdersStackScreen = () => (
  <OrdersStack.Navigator
    screenOptions={{
      headerShown: false,
    }}
  >
    <OrdersStack.Screen name="OrdersListMain" component={OrdersListScreen} />
    <OrdersStack.Screen name="OrderDetail" component={OrderDetailScreen} />
    <OrdersStack.Screen name="LabelPreview" component={LabelPreviewScreen} />
    <OrdersStack.Screen name="NewOnline" component={NewOnlineScreen} />
    <OrdersStack.Screen name="EcommerceChatDetail" component={EcommerceChatDetailScreen} />
  </OrdersStack.Navigator>
);

// Dashboard widget: daftar detail memakai kartu & halaman rincian pesanan yang sama dengan Pesanan V2
const DashboardStackScreen = () => (
  <DashboardStack.Navigator
    screenOptions={{
      headerShown: false,
    }}
  >
    <DashboardStack.Screen name="DashboardMain" component={DashboardScreen} />
    <DashboardStack.Screen name="WidgetDetail" component={WidgetDetailScreen} />
    <DashboardStack.Screen name="BelumBind" component={BelumBindScreen} />
    <DashboardStack.Screen name="OrderDetail" component={OrderDetailScreen} />
    <DashboardStack.Screen name="LabelPreview" component={LabelPreviewScreen} />
    <DashboardStack.Screen name="EcommerceChatDetail" component={EcommerceChatDetailScreen} />
    <DashboardStack.Screen name="NewOnline" component={NewOnlineScreen} />
  </DashboardStack.Navigator>
);

const PesananV2StackScreen = () => (
  <PesananV2Stack.Navigator
    screenOptions={{
      headerShown: false,
    }}
  >
    <PesananV2Stack.Screen name="PesananV2Main" component={PesananV2Screen} />
    <PesananV2Stack.Screen name="OrderDetail" component={OrderDetailScreen} />
    <PesananV2Stack.Screen name="LabelPreview" component={LabelPreviewScreen} />
    <PesananV2Stack.Screen name="NewOnline" component={NewOnlineScreen} />
    <PesananV2Stack.Screen name="EcommerceChatDetail" component={EcommerceChatDetailScreen} />
  </PesananV2Stack.Navigator>
);

const PenarikanStackScreen = () => (
  <PenarikanStack.Navigator
    screenOptions={{
      headerShown: false,
    }}
  >
    <PenarikanStack.Screen name="PenarikanMain" component={PenarikanScreen} />
    <PenarikanStack.Screen name="OrderDetail" component={OrderDetailScreen} />
    <PenarikanStack.Screen name="LabelPreview" component={LabelPreviewScreen} />
    <PenarikanStack.Screen name="NewOnline" component={NewOnlineScreen} />
    <PenarikanStack.Screen name="EcommerceChatDetail" component={EcommerceChatDetailScreen} />
  </PenarikanStack.Navigator>
);

const ScanSearchStackScreen = () => (
  <ScanSearchStack.Navigator
    screenOptions={{
      headerShown: false,
    }}
  >
    <ScanSearchStack.Screen name="ScanSearchMain" component={ScanSearchScreen} />
    <ScanSearchStack.Screen
      name="OrderDetail"
      component={OrderDetailScreen}
      options={{
        headerShown: true,
        headerStyle: { backgroundColor: '#f59e0b' },
        headerTintColor: '#fff',
        headerTitleStyle: { fontWeight: '600' },
        title: 'Detail Pesanan',
      }}
    />
    <ScanSearchStack.Screen name="LabelPreview" component={LabelPreviewScreen} />
    <ScanSearchStack.Screen name="NewOnline" component={NewOnlineScreen} />
  </ScanSearchStack.Navigator>
);

const WhatsAppChatStackScreen = () => (
  <WhatsAppChatStack.Navigator screenOptions={{ headerShown: false }}>
    <WhatsAppChatStack.Screen name="WhatsAppChatMain" component={WhatsAppChatScreen} />
    <WhatsAppChatStack.Screen name="WhatsAppChatDetail" component={WhatsAppChatDetailScreen} />
  </WhatsAppChatStack.Navigator>
);

const EcommerceChatStackScreen = () => (
  <EcommerceChatStack.Navigator
    screenOptions={{
      headerShown: false,
    }}
  >
    <EcommerceChatStack.Screen name="EcommerceChatMain" component={EcommerceChatScreen} />
    <EcommerceChatStack.Screen name="EcommerceChatDetail" component={EcommerceChatDetailScreen} />
    <EcommerceChatStack.Screen
      name="OrderDetail"
      component={OrderDetailScreen}
      options={{
        headerShown: true,
        headerStyle: { backgroundColor: '#f59e0b' },
        headerTintColor: '#fff',
        headerTitleStyle: { fontWeight: '600' },
        title: 'Detail Pesanan',
      }}
    />
    <EcommerceChatStack.Screen name="NewOnline" component={NewOnlineScreen} />
  </EcommerceChatStack.Navigator>
);

const NaikkanProdukStackScreen = () => (
  <NaikkanProdukStack.Navigator
    screenOptions={{
      headerShown: false,
    }}
  >
    <NaikkanProdukStack.Screen name="NaikkanProdukMain" component={NaikkanProdukScreen} />
    <NaikkanProdukStack.Screen name="BoostProduk" component={BoostProdukScreen} />
  </NaikkanProdukStack.Navigator>
);

const ProsesOtomatisStackScreen = () => (
  <ProsesOtomatisStack.Navigator
    screenOptions={{
      headerShown: false,
    }}
  >
    <ProsesOtomatisStack.Screen name="ProsesOtomatisMain" component={ProsesOtomatisScreen} />
    <ProsesOtomatisStack.Screen name="ProsesOtomatisConfig" component={ProsesOtomatisConfigScreen} />
  </ProsesOtomatisStack.Navigator>
);

const FlashSaleStackScreen = () => (
  <FlashSaleStack.Navigator
    screenOptions={{
      headerShown: false,
    }}
  >
    <FlashSaleStack.Screen name="FlashSaleMain" component={FlashSaleScreen} />
    <FlashSaleStack.Screen name="CreateFlashSale" component={CreateFlashSaleScreen} />
  </FlashSaleStack.Navigator>
);

const PerangkatStackScreen = () => (
  <PerangkatStack.Navigator
    screenOptions={{
      headerShown: false,
    }}
  >
    <PerangkatStack.Screen name="PerangkatListMain" component={PerangkatListScreen} />
    <PerangkatStack.Screen name="PerangkatConfig" component={PerangkatConfigScreen} />
  </PerangkatStack.Navigator>
);

const PembelianStackScreen = () => (
  <PembelianStack.Navigator
    screenOptions={{
      headerShown: false,
    }}
  >
    <PembelianStack.Screen name="PembelianSearchMain" component={PembelianSearchScreen} />
    <PembelianStack.Screen name="PembelianRincian" component={PembelianRincianScreen} />
    <PembelianStack.Screen name="PembelianHutang" component={PembelianHutangScreen} />
    <PembelianStack.Screen name="PembelianPelunasan" component={PembelianPelunasanScreen} />
    <PembelianStack.Screen name="NewOnline" component={NewOnlineScreen} />
  </PembelianStack.Navigator>
);

const PenjualanStackScreen = () => (
  <PenjualanStack.Navigator
    screenOptions={{
      headerShown: false,
    }}
  >
    <PenjualanStack.Screen name="PenjualanSearchMain" component={PenjualanSearchScreen} />
    <PenjualanStack.Screen name="PenjualanRincian" component={PenjualanRincianScreen} />
  </PenjualanStack.Navigator>
);

const JurnalStackScreen = () => (
  <JurnalStack.Navigator
    screenOptions={{
      headerShown: false,
    }}
  >
    <JurnalStack.Screen name="JurnalSearchMain" component={JurnalSearchScreen} />
    <JurnalStack.Screen name="JurnalRincian" component={JurnalRincianScreen} />
  </JurnalStack.Navigator>
);

const PreOrderStackScreen = () => (
  <PreOrderStack.Navigator screenOptions={{ headerShown: false }}>
    <PreOrderStack.Screen name="PreOrderMain" component={PreOrderScreen} />
    <PreOrderStack.Screen name="BarangEdit" component={BarangEditScreen} />
  </PreOrderStack.Navigator>
);

// Geser dari tepi kiri membuka sidebar hanya di Home dan di layar daftar (layar pertama stack).
// Di layar dalam stack (Edit Barang, Detail Pesanan) maupun layar drawer yang punya tombol kembali
// (Stok Opname, Laba Rugi, POS, dst), geser kiri→kanan harus berarti "kembali", bukan buka sidebar.
const canSwipeOpenDrawer = (route: { name: string }) => {
  if (route.name === 'Main') return true;
  const state = (route as { state?: { type?: string; index?: number } }).state;
  return state?.type === 'stack' && state.index === 0;
};

const DrawerNavigatorContent = () => {
  // Tab menu tablet landscape (navigation/tabs): hanya aktif di tablet landscape; di HP/portrait tidak berpengaruh.
  const { onRouteFocus, markMenuNavigation } = useTabsActions();
  return (
    <TabletShell>
    <Drawer.Navigator
      drawerContent={(props) => (
        <CustomDrawerContent
          {...props}
          // Item menu drawer = pilihan pengguna (tab pratinjau yang ditinggalkan hilang); bukan tautan dari dalam layar.
          navigation={{
            ...props.navigation,
            navigate: ((...args: any[]) => {
              markMenuNavigation();
              return (props.navigation.navigate as any)(...args);
            }) as any,
          }}
        />
      )}
      screenOptions={({ route }) => ({
        headerShown: false,
        drawerStyle: {
          width: 280,
        },
        swipeEnabled: canSwipeOpenDrawer(route),
      })}
      screenListeners={({ route }) => ({
        focus: () => onRouteFocus(route.name),
      })}
      screenLayout={({ route, children }) => (
        <TabScreenLayout route={route}>{children}</TabScreenLayout>
      )}
    >
      {/* Home */}
      <Drawer.Screen name="Main" component={MainScreen} />
      <Drawer.Screen name="Dashboard" component={DashboardStackScreen} />

      {/* AI Assist */}
      <Drawer.Screen name="AIAssist" component={AIAssistScreen} />

      {/* POS Kasir */}
      <Drawer.Screen name="POSKasir" component={POSKasirScreen} />

      {/* MASTER Section - Using Stack Navigators */}
      <Drawer.Screen name="BarangList" component={BarangStackScreen} />
      <Drawer.Screen name="SupplierList" component={SupplierStackScreen} />
      <Drawer.Screen name="CustomerList" component={CustomerStackScreen} />
      <Drawer.Screen name="SatuanList" component={SatuanListScreen} />
      <Drawer.Screen name="BaganAkunList" component={BaganAkunListScreen} />
      <Drawer.Screen name="UserList" component={UserStackScreen} />
      <Drawer.Screen name="UploadScreen" component={UploadScreen} />
      <Drawer.Screen name="BundlingList" component={BundlingStackScreen} />
      <Drawer.Screen name="ImportBarang" component={ImportBarangScreen} />
      <Drawer.Screen name="WarehouseList" component={WarehouseStackScreen} />
      <Drawer.Screen name="KaryawanList" component={KaryawanStackScreen} />

      {/* TRANSAKSI Section - Pembelian - Using Stack Navigator */}
      <Drawer.Screen name="PembelianTambah" component={PembelianTambahScreen} />
      <Drawer.Screen name="PembelianSearch" component={PembelianStackScreen} />
      <Drawer.Screen name="PembelianPelunasan" component={PembelianPelunasanScreen} />
      <Drawer.Screen name="PembelianHutang" component={PembelianHutangScreen} />
      <Drawer.Screen name="PembelianRetur" component={PembelianReturScreen} />
      <Drawer.Screen name="PembelianDPBeli" component={PembelianDPBeliScreen} />
      <Drawer.Screen name="PreOrder" component={PreOrderStackScreen} />

      {/* TRANSAKSI Section - Penjualan - Using Stack Navigator */}
      <Drawer.Screen name="PenjualanTambah" component={PenjualanTambahScreen} />
      <Drawer.Screen name="PenjualanSearch" component={PenjualanStackScreen} />
      <Drawer.Screen name="PenjualanPelunasan" component={PenjualanPelunasanScreen} />
      <Drawer.Screen name="PenjualanPiutang" component={PenjualanPiutangScreen} />
      <Drawer.Screen name="PenjualanRetur" component={PenjualanReturScreen} />

      {/* TRANSAKSI Section - Jurnal */}
      <Drawer.Screen name="JurnalTambah" component={JurnalTambahScreen} />
      <Drawer.Screen name="JurnalSearch" component={JurnalStackScreen} />
      <Drawer.Screen name="JurnalBiaya" component={JurnalBiayaScreen} />

      {/* TRANSAKSI Section - Others */}
      <Drawer.Screen name="MutasiAkun" component={MutasiAkunScreen} />
      <Drawer.Screen name="StokOpname" component={StokOpnameScreen} />
      <Drawer.Screen name="PesanBarang" component={PesanBarangScreen} />
      <Drawer.Screen name="Absensi" component={AbsensiScreen} />
      <Drawer.Screen name="BayarGaji" component={BayarGajiScreen} />
      <Drawer.Screen name="HutangPiutang" component={HutangPiutangScreen} />
      <Drawer.Screen name="KonversiValas" component={KonversiValasScreen} />

      {/* ECOMMERCE Section - Using Stack Navigators */}
      <Drawer.Screen name="DiskonScreen" component={DiskonScreen} />
      <Drawer.Screen name="IklanShopee" component={IklanShopeeScreen} />
      <Drawer.Screen name="FlashSale" component={FlashSaleStackScreen} />
      <Drawer.Screen name="Pesanan" component={OrdersStackScreen} />
      <Drawer.Screen name="PesananV2" component={PesananV2StackScreen} />
      <Drawer.Screen name="EcommerceChat" component={EcommerceChatStackScreen} />
      <Drawer.Screen name="WhatsAppChat" component={WhatsAppChatStackScreen} />
      <Drawer.Screen name="Notifikasi" component={NotifikasiScreen} />
      <Drawer.Screen name="Penarikan" component={PenarikanStackScreen} />
      <Drawer.Screen name="ReturOnline" component={ReturOnlineScreen} />
      <Drawer.Screen name="BookingOrders" component={BookingOrdersScreen} />
      <Drawer.Screen name="Integration" component={IntegrationScreen} />
      <Drawer.Screen name="EcommerceToolsProduct" component={EcommerceToolsProductScreen} />
      <Drawer.Screen name="NaikkanProduk" component={NaikkanProdukStackScreen} />
      <Drawer.Screen name="ProsesOtomatis" component={ProsesOtomatisStackScreen} />
      <Drawer.Screen name="Pack" component={PackScreen} />
      <Drawer.Screen name="KesehatanToko" component={KesehatanTokoScreen} />
      <Drawer.Screen name="UrutanHarga" component={UrutanHargaScreen} />

      {/* LAPORAN Section - Using Stack Navigator for Perangkat */}
      <Drawer.Screen name="Neraca" component={NeracaScreen} />
      <Drawer.Screen name="LabaRugi" component={LabaRugiScreen} />
      <Drawer.Screen name="LabaMarketplace" component={LabaMarketplaceScreen} />
      <Drawer.Screen name="LaporanBarang" component={LaporanBarangScreen} />
      <Drawer.Screen name="Iklan" component={IklanScreen} />
      <Drawer.Screen name="PerangkatList" component={PerangkatStackScreen} />

      {/* SETTING Section */}
      <Drawer.Screen name="Setting" component={Settingscreen} />
      <Drawer.Screen name="UpdateLog" component={UpdateLogScreen} />
      <Drawer.Screen name="WaKontak" component={WaKontakScreen} />
      <Drawer.Screen name="ManageSubscription" component={ManageSubscriptionScreen} />
      <Drawer.Screen name="MySubscription" component={MySubscriptionScreen} />

      {/* Scan Out, Scan In & Scan Search - Special */}
      <Drawer.Screen name="ScanOut" component={ScanOutScreen} />
      <Drawer.Screen name="ScanIn" component={ScanInScreen} />
      <Drawer.Screen name="ScanSearch" component={ScanSearchStackScreen} />
    </Drawer.Navigator>
    </TabletShell>
  );
};

export default function DrawerNavigator() {
  const { isAuthenticated, isLoading } = useAuth();

  console.log('🧭 [DRAWER-NAVIGATOR] Render - isLoading:', isLoading, 'isAuthenticated:', isAuthenticated);

  if (isLoading) {
    console.log('🧭 [DRAWER-NAVIGATOR] Showing loading screen');
    return <LoadingScreen />;
  }

  if (!isAuthenticated) {
    console.log('🧭 [DRAWER-NAVIGATOR] User NOT authenticated - showing LoginScreen');
    return (
      <AuthStack.Navigator>
        <AuthStack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} />
      </AuthStack.Navigator>
    );
  }

  console.log('🧭 [DRAWER-NAVIGATOR] User IS authenticated - showing DrawerNavigator');
  return (
    <ChatProvider>
      <TabsProvider>
        <DrawerNavigatorContent />
      </TabsProvider>
    </ChatProvider>
  );
}
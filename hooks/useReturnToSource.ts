import { useCallback } from 'react';
import { BackHandler } from 'react-native';
import { CommonActions, StackActions, useFocusEffect } from '@react-navigation/native';

/**
 * Layar asal yang harus dituju saat tombol kembali ditekan di layar rincian (Rincian Penjualan/Pembelian)
 * yang dibuka dari Kartu Stok. Bentuknya argumen `navigate` bertingkat (drawer -> stack -> layar).
 */
export interface ReturnTarget {
  name: string;
  params?: any;
}

/**
 * Rekam posisi layar yang SEDANG aktif (dari akar navigator sampai layar ini) sebagai target `navigate` bertingkat.
 * Dipanggil saat klik ID di Kartu Stok, sebelum pindah menu.
 */
export function captureReturnTarget(navigation: any): ReturnTarget | null {
  const chain: { name: string; params?: any }[] = [];
  let nav = navigation;
  while (nav) {
    const state = nav.getState?.();
    const current = state?.routes?.[state.index];
    if (!current) break;
    chain.unshift({ name: current.name, params: current.params });
    nav = nav.getParent?.();
  }
  if (chain.length === 0) return null;
  // Bangun dari dalam ke luar; params navigator luar (mis. {screen: ...} lama) sengaja dibuang
  let params = chain[chain.length - 1].params;
  for (let i = chain.length - 2; i >= 0; i--) {
    params = { screen: chain[i + 1].name, params };
  }
  return { name: chain[0].name, params };
}

/**
 * Tombol kembali (di layar maupun tombol back Android) untuk layar rincian yang dibuka dari Kartu Stok:
 * kembali ke layar asal (Kartu Stok) dengan keadaan terakhirnya, bukan ke daftar pencarian.
 * Tanpa `returnTo` di params, hook ini tidak melakukan apa-apa dan `goBackToSource()` mengembalikan false.
 *
 * @param listScreen nama layar daftar pada stack yang sama; layar rincian diganti dengannya setelah pergi
 *                   supaya membuka menu dari drawer tidak menampilkan rincian lama.
 */
export function useReturnToSource(navigation: any, returnTo: ReturnTarget | undefined, listScreen: string) {
  const goBackToSource = useCallback((): boolean => {
    if (!returnTo?.name) return false;
    const adaLayarDiBawah = (navigation.getState?.()?.index ?? 0) > 0;
    navigation.dispatch(CommonActions.navigate(returnTo.name, returnTo.params));
    navigation.dispatch(adaLayarDiBawah ? StackActions.pop() : StackActions.replace(listScreen));
    return true;
  }, [navigation, returnTo, listScreen]);

  useFocusEffect(
    useCallback(() => {
      if (!returnTo?.name) return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => goBackToSource());
      return () => sub.remove();
    }, [returnTo, goBackToSource])
  );

  return { hasReturn: !!returnTo?.name, goBackToSource };
}

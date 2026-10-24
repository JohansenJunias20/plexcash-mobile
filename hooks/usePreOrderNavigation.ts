import { useCallback } from 'react';
import { useNavigation } from '@react-navigation/native';
import { useAuth } from '../context/AuthContext';
import { useAccess } from '../context/AccessContext';
import { buildPreOrderNavArgs, canAccessPreOrderMenu } from '../utils/preorderNavigationHelper';

export function usePreOrderNavigation() {
  const navigation = useNavigation<any>();
  const { user } = useAuth();
  const { access, role } = useAccess();

  const canOpenPreOrder = canAccessPreOrderMenu(access, role, (user as any)?.email);

  const openPreOrder = useCallback(
    (poId?: number | null) => {
      const navArgs = buildPreOrderNavArgs(poId, canOpenPreOrder);
      if (!navArgs) return;
      navigation.navigate(navArgs.routeName, navArgs.params);
    },
    [canOpenPreOrder, navigation]
  );

  return { canOpenPreOrder, openPreOrder };
}

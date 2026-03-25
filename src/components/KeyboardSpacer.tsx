import React, { useEffect, useState } from 'react';
import { View, Keyboard } from 'react-native';

export default function KeyboardSpacer() {
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    const keyboardDidShow = () => setKeyboardVisible(true);
    const keyboardDidHide = () => setKeyboardVisible(false);

    const showListener = Keyboard.addListener('keyboardDidShow', keyboardDidShow);
    const hideListener = Keyboard.addListener('keyboardDidHide', keyboardDidHide);

    return () => {
      showListener?.remove();
      hideListener?.remove();
    };
  }, []);

  if (!keyboardVisible) return null;

  return <View style={{ height: 70 }} />;
}
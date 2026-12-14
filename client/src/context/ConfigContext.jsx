import { createContext, useContext, useEffect, useState } from 'react';
import { configService } from '../services/parkbayService';

const ConfigContext = createContext({ config: null, error: '' });

export function ConfigProvider({ children }) {
  const [state, setState] = useState({ config: null, error: '' });
  useEffect(() => {
    configService.get()
      .then((data) => setState({ config: data.config, error: '' }))
      .catch(() => setState({ config: null, error: 'Cannot reach the ParkBay server.' }));
  }, []);
  return <ConfigContext.Provider value={state}>{children}</ConfigContext.Provider>;
}

export const useConfig = () => useContext(ConfigContext);

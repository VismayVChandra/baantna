import { RouterProvider } from 'react-router-dom';
import { Toaster } from 'sonner';
import ConfigMissingScreen from './app/ConfigMissingScreen';
import { router } from './app/router';
import { useTheme } from './app/theme-context';
import { isSupabaseConfigured } from './lib/supabase';

export default function App() {
  const { resolved } = useTheme();

  return (
    <>
      {isSupabaseConfigured ? <RouterProvider router={router} /> : <ConfigMissingScreen />}
      <Toaster
        theme={resolved}
        position="top-center"
        closeButton
        toastOptions={{
          style: {
            background: 'var(--surface)',
            color: 'var(--ink)',
            border: '1px solid var(--border)',
          },
        }}
      />
    </>
  );
}

import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, Navigate } from 'react-router-dom';
import { FullPageLoader } from '../components/ui/Spinner';
import AuthLayout from '../features/auth/AuthLayout';
import RouteErrorPage from '../pages/RouteErrorPage';
import AppShell from './AppShell';
import RequireAuth from './RequireAuth';

const LandingPage = lazy(() => import('../features/landing/LandingPage'));
const LoginPage = lazy(() => import('../features/auth/LoginPage'));
const SignupPage = lazy(() => import('../features/auth/SignupPage'));
const ForgotPasswordPage = lazy(() => import('../features/auth/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('../features/auth/ResetPasswordPage'));
const CallbackPage = lazy(() => import('../features/auth/CallbackPage'));
const JoinPage = lazy(() => import('../pages/JoinPage'));
const MoneyDashboardPage = lazy(() => import('../features/money/MoneyDashboardPage'));
const TransactionsPage = lazy(() => import('../features/money/TransactionsPage'));
const TransactionFormPage = lazy(() => import('../features/money/TransactionFormPage'));
const CategoriesPage = lazy(() => import('../features/money/CategoriesPage'));
const SpacesListPage = lazy(() => import('../features/spaces/SpacesListPage'));
const CreateSpacePage = lazy(() => import('../features/spaces/CreateSpacePage'));
const SpaceOverviewPage = lazy(() => import('../features/spaces/SpaceOverviewPage'));
const SpaceSettingsPage = lazy(() => import('../features/spaces/SpaceSettingsPage'));
const SpaceAnalyticsPage = lazy(() => import('../features/spaces/SpaceAnalyticsPage'));
const NewExpensePage = lazy(() => import('../features/expenses/NewExpensePage'));
const ExpenseDetailPage = lazy(() => import('../features/expenses/ExpenseDetailPage'));
const BalancesPage = lazy(() => import('../features/balances/BalancesPage'));
const TripSummaryPage = lazy(() => import('../features/trips/TripSummaryPage'));
const LegacySettleRedirect = lazy(() => import('../features/balances/LegacySettleRedirect'));
const GoalsListPage = lazy(() => import('../features/goals/GoalsListPage'));
const GoalFormPage = lazy(() => import('../features/goals/GoalFormPage'));
const GoalDetailPage = lazy(() => import('../features/goals/GoalDetailPage'));
const WishlistPage = lazy(() => import('../features/purpose/WishlistPage'));
const SpendWithPurposePage = lazy(() => import('../features/purpose/SpendWithPurposePage'));
const InsightsPage = lazy(() => import('../features/purpose/InsightsPage'));
const ChallengesPage = lazy(() => import('../features/challenges/ChallengesPage'));
const NotificationsPage = lazy(() => import('../features/notifications/NotificationsPage'));
const SettingsPage = lazy(() => import('../features/settings/SettingsPage'));
const NotFoundPage = lazy(() => import('../pages/NotFoundPage'));

/** Full-page Suspense wrapper for public, standalone routes. */
function page(node: ReactNode) {
  return <Suspense fallback={<FullPageLoader label="Loading�" />}>{node}</Suspense>;
}

export const router = createBrowserRouter(
  [
    { path: '/', element: page(<LandingPage />), errorElement: <RouteErrorPage /> },
    {
      path: '/auth',
      element: <AuthLayout />,
      errorElement: <RouteErrorPage />,
      children: [
        { index: true, element: <Navigate to="/auth/login" replace /> },
        // AuthLayout supplies its own Suspense boundary around <Outlet />.
        { path: 'login', element: <LoginPage /> },
        { path: 'signup', element: <SignupPage /> },
        { path: 'forgot-password', element: <ForgotPasswordPage /> },
        { path: 'reset-password', element: <ResetPasswordPage /> },
        { path: 'callback', element: <CallbackPage /> },
      ],
    },
    { path: '/join/:token', element: page(<JoinPage />), errorElement: <RouteErrorPage /> },
    { path: '/join/code/:code', element: page(<JoinPage />), errorElement: <RouteErrorPage /> },
    {
      element: <RequireAuth />,
      errorElement: <RouteErrorPage />,
      children: [
        {
          path: '/app',
          element: <AppShell />,
          children: [
            { index: true, element: <Navigate to="/app/money" replace /> },
            { path: 'money', element: <MoneyDashboardPage /> },
            { path: 'money/transactions', element: <TransactionsPage /> },
            { path: 'money/transactions/new', element: <TransactionFormPage /> },
            { path: 'money/transactions/:id/edit', element: <TransactionFormPage /> },
            { path: 'money/categories', element: <CategoriesPage /> },
            { path: 'money/insights', element: <InsightsPage /> },
            { path: 'spaces', element: <SpacesListPage /> },
            { path: 'spaces/new', element: <CreateSpacePage /> },
            { path: 'spaces/:spaceId', element: <SpaceOverviewPage /> },
            { path: 'spaces/:spaceId/settings', element: <SpaceSettingsPage /> },
            { path: 'spaces/:spaceId/balances', element: <BalancesPage /> },
            { path: 'spaces/:spaceId/analytics', element: <SpaceAnalyticsPage /> },
            { path: 'trips/:spaceId/export', element: <TripSummaryPage /> },
            { path: 'spaces/:spaceId/settle', element: <LegacySettleRedirect /> },
            { path: 'spaces/:spaceId/expenses/new', element: <NewExpensePage /> },
            { path: 'spaces/:spaceId/expenses/:expenseId', element: <ExpenseDetailPage /> },
            { path: 'goals', element: <GoalsListPage /> },
            { path: 'goals/new', element: <GoalFormPage /> },
            { path: 'goals/wishlist', element: <WishlistPage /> },
            { path: 'goals/purpose', element: <SpendWithPurposePage /> },
            { path: 'goals/challenges', element: <ChallengesPage /> },
            { path: 'goals/:goalId', element: <GoalDetailPage /> },
            { path: 'goals/:goalId/edit', element: <GoalFormPage /> },
            { path: 'notifications', element: <NotificationsPage /> },
            { path: 'settings', element: <SettingsPage /> },
          ],
        },
      ],
    },
    { path: '*', element: page(<NotFoundPage />), errorElement: <RouteErrorPage /> },
  ],
  { basename: import.meta.env.BASE_URL },
);
import { Navigate, useParams } from 'react-router-dom';

/** Legacy `/app/spaces/:spaceId/settle` link: opens balances with the record sheet. */
export default function LegacySettleRedirect() {
  const { spaceId } = useParams<{ spaceId: string }>();
  return <Navigate to={`/app/spaces/${spaceId ?? ''}/balances?settle=1`} replace />;
}

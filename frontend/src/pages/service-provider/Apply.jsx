// Joining NCC as a service partner: mobile number and OTP only. Everything
// else is collected in E-KYC, which opens straight after.
import PartnerJoin from './Join';

export default function ServiceProviderApply() {
  return <PartnerJoin mode="join" />;
}

import type { NavGroup } from '@asvia/ui-astro';
import type { MemberRole } from '../env';

export function getTenantNavGroups(
  tenantId: string,
  roles: MemberRole[],
  currentPath: string
): NavGroup[] {
  const isOwner = roles.includes('OWNER');
  const isOperator = roles.includes('OPERATOR');
  const isInvestor = roles.includes('INVESTOR');

  const rawGroups = [
    {
      title: 'Utama',
      items: [
        {
          label: 'Ringkasan',
          href: `/app/${tenantId}`,
          active: currentPath === `/app/${tenantId}`,
          visible: true,
        },
      ],
    },
    {
      title: 'Operasional',
      items: [
        {
          label: 'Transaksi Harian',
          href: `/app/${tenantId}/transactions`,
          active: currentPath === `/app/${tenantId}/transactions`,
          visible: isOwner || isOperator,
        },
      ],
    },
    {
      title: 'Kemitraan & Modal',
      items: [
        {
          label: 'Modal & Bagi Hasil',
          href: `/app/${tenantId}/capital`,
          active: currentPath === `/app/${tenantId}/capital`,
          visible: isOwner || isInvestor,
        },
        {
          label: 'Tutup Buku',
          href: `/app/${tenantId}/distributions`,
          active: currentPath === `/app/${tenantId}/distributions`,
          visible: isOwner || isInvestor,
        },
      ],
    },
    {
      title: 'Manajemen Bisnis',
      items: [
        {
          label: 'Cabang & Operator',
          href: `/app/${tenantId}/branches`,
          active: currentPath === `/app/${tenantId}/branches`,
          visible: isOwner,
        },
        {
          label: 'Anggota & Klaim',
          href: `/app/${tenantId}/members`,
          active: currentPath === `/app/${tenantId}/members`,
          visible: isOwner,
        },
        {
          label: 'Pengaturan Bisnis',
          href: `/app/${tenantId}/settings`,
          active: currentPath === `/app/${tenantId}/settings`,
          visible: isOwner,
        },
      ],
    },
  ];

  return rawGroups
    .map((group) => ({
      title: group.title,
      items: group.items
        .filter((item) => item.visible)
        .map(({ label, href, active }) => ({ label, href, active })),
    }))
    .filter((group) => group.items.length > 0);
}

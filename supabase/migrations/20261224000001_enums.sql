-- 0001: enums
-- All money is BIGINT paise; percentages are integer basis points (1% = 100 bp).

create type space_type           as enum ('friends','trip','outing','hostel','project','custom');
create type space_status         as enum ('active','archived');
create type member_role          as enum ('owner','admin','member');
create type member_status        as enum ('active','left','removed');
create type expense_status       as enum ('active','voided');
create type expense_category     as enum ('food','groceries','transport','accommodation','activities',
                                           'shopping','utilities','entertainment','health','education',
                                           'rent','bills','gifts','general','other');
create type payment_method       as enum ('upi','cash','card','bank_transfer','other');
create type split_method         as enum ('equal','custom','percentage','shares','itemized');
create type charge_kind          as enum ('fee','tax','tip','service','discount','other');
create type charge_allocation    as enum ('equal','proportional','exact');
create type settlement_method    as enum ('upi','cash','card','bank_transfer','other');
create type settlement_status    as enum ('pending','confirmed','disputed','cancelled','reversed');
create type tx_type              as enum ('income','expense','refund');
create type tx_tag               as enum ('necessary','planned','unplanned','impulse');
create type goal_status          as enum ('active','completed','archived');
create type contribution_kind    as enum ('manual','redirect','challenge','withdrawal','adjustment');
create type wishlist_status      as enum ('waiting','ready','purchased','postponed','removed');
create type wishlist_priority    as enum ('low','medium','high');
create type decision_action      as enum ('spent','redirected_full','redirected_partial','skipped');
create type challenge_status     as enum ('active','completed','abandoned','expired');
create type challenge_unit       as enum ('paise','days','count');
create type account_class        as enum ('asset','liability','income','expense','equity');
create type account_kind         as enum ('wallet','goal','receivable','payable','income','expense','external');
create type journal_kind         as enum ('opening_balance','personal_income','personal_expense',
                                           'personal_refund','goal_contribution','goal_withdrawal',
                                           'shared_expense','settlement');

import {
    type AccountTemplate,
    flattenTemplate,
    type TemplateGroup,
} from './types.ts';

/**
 * A short version of the RRiF chart of accounts for Croatian companies.
 * Every code was checked against RRiF's own "Računski plan za poduzetnike",
 * edition XXVII (https://www.rrif.hr/dok/preuzimanje/RRIF-RP2024.pdf). Names
 * are shortened.
 *
 * Left out on purpose:
 * - trading and production (classes 5 and 6, groups 70 to 74 and 76). Group
 *   71, cost of goods sold, is an expense inside class 7, which is income
 *   here. The profit and loss report adds a group's children up without
 *   looking at their class, so it would count as income.
 * - 49 and 79, which move costs and results between classes. Numera's year
 *   closing posts straight from the income and expense accounts, to an
 *   equity account such as 950.
 */
const groups: TemplateGroup[] = [
    {
        code: '0',
        name: 'Dugotrajna imovina',
        accountClass: 'asset',
        groups: [
            {
                code: '01',
                name: 'Nematerijalna imovina',
                accounts: [
                    ['012', 'Softver i ostala prava'],
                    ['019', 'Akumulirana amortizacija nematerijalne imovine'],
                ],
            },
            {
                code: '03',
                name: 'Postrojenja, oprema, alati i transportna sredstva',
                accounts: [
                    ['031', 'Oprema'],
                    ['032', 'Alati, inventar i transportna imovina'],
                    ['037', 'Materijalna imovina u pripremi'],
                    ['039', 'Akumulirana amortizacija postrojenja i opreme'],
                ],
            },
        ],
    },
    {
        code: '1',
        name: 'Novac i kratkotrajna potraživanja',
        accountClass: 'asset',
        groups: [
            {
                code: '10',
                name: 'Novac u bankama i blagajnama',
                accounts: [
                    ['100', 'Transakcijski računi u bankama'],
                    ['102', 'Blagajne'],
                    ['103', 'Devizni računi'],
                ],
            },
            {
                code: '11',
                name: 'Kratkotrajna financijska imovina',
                accounts: [['115', 'Dani zajmovi, depoziti i slično']],
            },
            {
                code: '12',
                name: 'Potraživanja',
                accounts: [
                    ['120', 'Potraživanja od kupaca'],
                    ['121', 'Kupci iz EU i trećih zemalja'],
                    ['125', 'Potraživanja za predujmove za usluge'],
                ],
            },
            {
                code: '13',
                name: 'Potraživanja od zaposlenih i ostala potraživanja',
                accounts: [
                    ['130', 'Potraživanja od zaposlenih'],
                    ['133', 'Potraživanja od članova poduzetnika'],
                    ['138', 'Ostala poslovna potraživanja'],
                ],
            },
            {
                code: '14',
                name: 'Potraživanja od države za poreze i doprinose',
                accounts: [
                    ['140', 'Porez na dodanu vrijednost (pretporez)'],
                    ['143', 'Potraživanja za porez na dobitak i po odbitku'],
                ],
            },
            {
                code: '15',
                name: 'Ostala potraživanja od državnih institucija',
                accounts: [
                    ['150', 'Potraživanja od HZZO-a za bolovanja'],
                    ['155', 'Ostala potraživanja od državnih institucija'],
                ],
            },
            {
                code: '19',
                name: 'Plaćeni troškovi budućeg razdoblja i obračunani prihodi',
                accounts: [
                    ['190', 'Unaprijed plaćeni troškovi'],
                    ['191', 'Obračunani prihodi'],
                ],
            },
        ],
    },
    {
        code: '2',
        name: 'Kratkoročne i dugoročne obveze',
        accountClass: 'liability',
        groups: [
            {
                code: '21',
                name: 'Kratkoročne financijske obveze',
                accounts: [
                    ['214', 'Obveze za zajmove i depozite'],
                    ['215', 'Obveze prema bankama'],
                    ['216', 'Obveze prema izdavateljima kreditnih kartica'],
                ],
            },
            {
                code: '22',
                name: 'Obveze prema dobavljačima i za predujmove',
                accounts: [
                    ['220', 'Dobavljači u zemlji'],
                    ['221', 'Dobavljači iz EU i inozemstva'],
                    ['222', 'Dobavljači fizičke osobe'],
                    ['225', 'Obveze za predujmove'],
                ],
            },
            {
                code: '23',
                name: 'Obveze prema zaposlenima i ostale obveze',
                accounts: [
                    ['230', 'Obveze prema zaposlenicima'],
                    ['239', 'Ostale kratkoročne obveze'],
                ],
            },
            {
                code: '24',
                name: 'Obveze za poreze, doprinose i slična davanja',
                accounts: [
                    ['240', 'Obveze za porez na dodanu vrijednost'],
                    ['241', 'Obveze za porez na dohodak'],
                    ['242', 'Obveze za doprinose za osiguranja'],
                    ['243', 'Obveze za porez na dobitak i po odbitku'],
                    ['245', 'Obveze za članarinu turističkim zajednicama'],
                    ['246', 'Obveze za članarinu komori'],
                    ['248', 'Obveze za lokalne poreze'],
                    ['249', 'Ostale obveze javnih davanja'],
                ],
            },
            {
                code: '25',
                name: 'Dugoročne obveze',
                accounts: [
                    ['251', 'Dugoročne obveze za zajmove i depozite'],
                    ['252', 'Dugoročne obveze prema bankama'],
                    ['253', 'Dugoročne obveze iz lizinga'],
                ],
            },
            {
                code: '29',
                name: 'Odgođeno plaćanje troškova i prihod budućeg razdoblja',
                accounts: [
                    ['290', 'Odgođeno plaćanje troškova'],
                    ['295', 'Odgođeno priznavanje prihoda'],
                ],
            },
        ],
    },
    {
        code: '3',
        name: 'Zalihe materijala i sitnog inventara',
        accountClass: 'asset',
        groups: [
            {
                code: '31',
                name: 'Sirovine i materijal na zalihi',
                accounts: [['310', 'Sirovine i materijal u skladištu']],
            },
            {
                code: '35',
                name: 'Zalihe sitnog inventara',
                accounts: [['350', 'Sitan inventar na zalihi']],
            },
            {
                code: '36',
                name: 'Sitan inventar u uporabi',
                accounts: [
                    ['360', 'Sitan inventar u uporabi'],
                    ['363', 'Otpis sitnog inventara'],
                ],
            },
        ],
    },
    {
        code: '4',
        name: 'Troškovi prema vrstama i ostali rashodi',
        accountClass: 'expense',
        groups: [
            {
                code: '40',
                name: 'Materijalni troškovi',
                accounts: [
                    ['400', 'Sirovine i materijal'],
                    ['401', 'Materijal administracije, uprave i prodaje'],
                    ['404', 'Sitan inventar, ambalaža i autogume'],
                    ['406', 'Energija za obavljanje usluga'],
                    ['407', 'Energija u administraciji, upravi i prodaji'],
                ],
            },
            {
                code: '41',
                name: 'Troškovi usluga',
                accounts: [
                    ['410', 'Prijevoz, telefon, internet i pošta'],
                    ['411', 'Vanjske usluge pri obavljanju usluga'],
                    ['412', 'Održavanje i zaštita'],
                    ['413', 'Registracija vozila i dozvole'],
                    ['414', 'Zakup i lizing'],
                    ['415', 'Promidžba, sponzorstva i sajmovi'],
                    ['416', 'Intelektualne i osobne usluge'],
                    ['417', 'Komunalne usluge'],
                    ['418', 'Reprezentacija'],
                    ['419', 'Ostale vanjske usluge'],
                ],
            },
            {
                code: '42',
                name: 'Troškovi osoblja',
                accounts: [
                    ['420', 'Neto plaće i nadoknade'],
                    ['421', 'Porez na dohodak iz plaća'],
                    ['422', 'Doprinosi iz plaća'],
                    ['423', 'Doprinosi na plaće'],
                ],
            },
            {
                code: '43',
                name: 'Amortizacija',
                accounts: [
                    ['430', 'Amortizacija nematerijalne imovine'],
                    ['431', 'Amortizacija materijalne imovine'],
                    ['432', 'Amortizacija osobnih automobila'],
                ],
            },
            {
                code: '44',
                name: 'Vrijednosno usklađenje imovine',
                accounts: [['445', 'Usklađenje kratkotrajnih potraživanja']],
            },
            {
                code: '46',
                name: 'Ostali troškovi poslovanja',
                accounts: [
                    ['460', 'Dnevnice i putni troškovi'],
                    ['461', 'Nadoknade troškova, dodatci i stipendije'],
                    ['462', 'Otpremnine, darovi i nagrade'],
                    ['464', 'Premije osiguranja'],
                    ['465', 'Bankovne usluge i platni promet'],
                    ['466', 'Članarine i slična davanja'],
                    ['467', 'Porezi koji ne ovise o dobitku i pristojbe'],
                    ['468', 'Troškovi prava korištenja'],
                    ['469', 'Ostali nematerijalni troškovi'],
                ],
            },
            {
                code: '47',
                name: 'Financijski rashodi',
                accounts: [
                    ['473', 'Kamate'],
                    ['474', 'Zatezne kamate'],
                    ['475', 'Negativne tečajne razlike'],
                    ['479', 'Ostali financijski troškovi'],
                ],
            },
            {
                code: '48',
                name: 'Ostali poslovni rashodi',
                accounts: [
                    ['481', 'Otpisi potraživanja'],
                    ['482', 'Otpisi nematerijalne i materijalne imovine'],
                    ['484', 'Kazne, penali i nadoknade šteta'],
                    ['486', 'Darovanja do 2 % prihoda'],
                    ['489', 'Ostali rashodi'],
                ],
            },
        ],
    },
    {
        code: '7',
        name: 'Prihodi razdoblja',
        accountClass: 'income',
        groups: [
            {
                code: '75',
                name: 'Prihodi od prodaje proizvoda i usluga',
                accounts: [
                    ['751', 'Prihodi od prodaje usluga'],
                    ['754', 'Prihodi od prodaje usluga u inozemstvo'],
                    ['756', 'Prihodi od zakupa i najmova'],
                ],
            },
            {
                code: '77',
                name: 'Financijski prihodi',
                accounts: [
                    ['771', 'Prihodi od kamata'],
                    ['772', 'Pozitivne tečajne razlike'],
                    ['779', 'Ostali financijski prihodi'],
                ],
            },
            {
                code: '78',
                name: 'Ostali poslovni prihodi',
                accounts: [
                    ['780', 'Prihodi od otpisa obveza i popusta'],
                    ['783', 'Refundacije, dotacije i subvencije'],
                    ['785', 'Ostali poslovni prihodi'],
                    ['786', 'Državne potpore'],
                ],
            },
        ],
    },
    {
        // Only income tax is posted here, so the class is an expense.
        code: '8',
        name: 'Financijski rezultat poslovanja',
        accountClass: 'expense',
        groups: [
            {
                code: '80',
                name: 'Dobitak ili gubitak razdoblja',
                accounts: [['803', 'Porez na dobitak']],
            },
        ],
    },
    {
        code: '9',
        name: 'Kapital i pričuve',
        accountClass: 'equity',
        groups: [
            {
                code: '90',
                name: 'Temeljni (upisani) kapital',
                accounts: [['900', 'Upisani temeljni kapital']],
            },
            {
                code: '92',
                name: 'Pričuve iz dobitka',
                accounts: [['920', 'Zakonske pričuve']],
            },
            {
                code: '94',
                name: 'Zadržani dobitak ili preneseni gubitak',
                accounts: [
                    ['940', 'Zadržani dobitak'],
                    ['941', 'Preneseni gubitak'],
                ],
            },
            {
                code: '95',
                name: 'Dobitak ili gubitak poslovne godine',
                accounts: [
                    ['950', 'Dobitak poslovne godine'],
                    ['951', 'Gubitak poslovne godine'],
                ],
            },
        ],
    },
];

export const hrRrifTemplate: AccountTemplate = {
    id: 'hr-rrif',
    name: 'Croatian RRiF plan, short',
    description:
        'Accounts from the RRiF chart most service businesses post to, with Croatian names. Trading and production accounts are left out.',
    accounts: flattenTemplate(groups),
};

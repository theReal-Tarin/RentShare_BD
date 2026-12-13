export type OfficialUtilityType =
  | "electricity"
  | "piped_gas"
  | "water_utility";

export type OfficialUtility = {
  id: string;
  name: string;
  bangla: string;
  category: OfficialUtilityType;
  description: string;
  website: string;
};

export const OFFICIAL_UTILITIES:
  readonly OfficialUtility[] = [

  // ======================================
  // ELECTRICITY
  // ======================================

  {
    id: "bpdb",
    name: "Bangladesh Power Development Board (BPDB)",
    bangla: "বাংলাদেশ বিদ্যুৎ উন্নয়ন বোর্ড",
    category: "electricity",
    description:
      "Electricity distribution and customer service information.",
    website: "https://bpdb.gov.bd/",
  },

  {
    id: "breb",
    name: "Bangladesh Rural Electrification Board (BREB)",
    bangla: "বাংলাদেশ পল্লী বিদ্যুতায়ন বোর্ড",
    category: "electricity",
    description:
      "Rural electrification and Palli Bidyut Samity information.",
    website: "https://reb.gov.bd/",
  },

  {
    id: "desco",
    name: "Dhaka Electric Supply Company (DESCO)",
    bangla: "ঢাকা ইলেকট্রিক সাপ্লাই কোম্পানি",
    category: "electricity",
    description:
      "Electricity distribution and customer services in designated service areas.",
    website: "https://desco.gov.bd/",
  },

  {
    id: "dpdc",
    name: "Dhaka Power Distribution Company (DPDC)",
    bangla: "ঢাকা পাওয়ার ডিস্ট্রিবিউশন কোম্পানি",
    category: "electricity",
    description:
      "Electricity distribution, billing and customer information.",
    website: "https://dpdc.gov.bd/",
  },

  {
    id: "nesco",
    name: "Northern Electricity Supply (NESCO)",
    bangla: "নর্দান ইলেকট্রিসিটি সাপ্লাই",
    category: "electricity",
    description:
      "Electricity distribution in designated northern service areas.",
    website: "https://nesco.gov.bd/",
  },

  {
    id: "wzpdcl",
    name: "West Zone Power Distribution Company",
    bangla: "ওয়েস্ট জোন পাওয়ার ডিস্ট্রিবিউশন কোম্পানি",
    category: "electricity",
    description:
      "Electricity distribution and customer support in designated western and southwestern service areas.",
    website: "https://wzpdcl.gov.bd/",
  },

  // ======================================
  // PIPED NATURAL GAS
  // ======================================

  {
    id: "titas",
    name: "Titas Gas",
    bangla: "তিতাস গ্যাস",
    category: "piped_gas",
    description:
      "Piped natural gas customer services and official information.",
    website: "https://titasgas.gov.bd/",
  },

  {
    id: "petrobangla",
    name: "Petrobangla Distribution Network",
    bangla: "পেট্রোবাংলা গ্যাস বিতরণ নেটওয়ার্ক",
    category: "piped_gas",
    description:
      "Find information about Titas, Bakhrabad, Jalalabad, Pashchimanchal, Karnaphuli and Sundarban gas distribution companies.",
    website:
      "https://petrobangla.org.bd/pages/static-pages/6922e047933eb65569e26515",
  },

  // ======================================
  // WATER SUPPLY
  // ======================================

  {
    id: "dhaka-wasa",
    name: "Dhaka WASA",
    bangla: "ঢাকা ওয়াসা",
    category: "water_utility",
    description:
      "Water supply, sewerage and customer service information.",
    website: "https://dwasa.gov.bd/",
  },

  {
    id: "chattogram-wasa",
    name: "Chattogram WASA",
    bangla: "চট্টগ্রাম ওয়াসা",
    category: "water_utility",
    description:
      "Water supply and customer services in designated Chattogram service areas.",
    website: "https://ctg-wasa.org.bd/",
  },

  {
    id: "khulna-wasa",
    name: "Khulna WASA",
    bangla: "খুলনা ওয়াসা",
    category: "water_utility",
    description:
      "Water supply and sewerage authority information.",
    website: "https://kwasa.gov.bd/",
  },

  {
    id: "rajshahi-wasa",
    name: "Rajshahi WASA",
    bangla: "রাজশাহী ওয়াসা",
    category: "water_utility",
    description:
      "Water supply authority and customer information.",
    website: "https://rajshahiwasa.org.bd/",
  },

  {
    id: "dphe",
    name: "Department of Public Health Engineering (DPHE)",
    bangla: "জনস্বাস্থ্য প্রকৌশল অধিদপ্তর",
    category: "water_utility",
    description:
      "Public water supply, sanitation and infrastructure information. Not a universal household billing provider.",
    website: "https://dphe.gov.bd/",
  },
];

export function getOfficialUtilities(
  category: unknown
): OfficialUtility[] {
  return OFFICIAL_UTILITIES.filter(
    (item) => item.category === category
  );
}

/** Fictional screen content, not operational prices, rules, or Admin settings. */
export const CATEGORIES = ["Ride", "Buy & eat", "Deliver", "Work & services", "Learn", "Discover", "Wallet", "Account"] as const;
export type Category = typeof CATEGORIES[number];
export type Field = { label: string; value: string; options?: string[]; multiline?: boolean };
export type Screen = { title: string; description: string; rows?: string[]; fields?: Field[]; action: string; kind?: "payment" | "tracking" | "chat" | "lesson" };
export type Journey = { id: string; category: Category; title: string; description: string; amount?: string; screens: Screen[] };

const payment: Screen = { title: "Choose payment", description: "Try a payment method and review the sample total. All payment outcomes are simulated.", kind: "payment", fields: [{ label: "Payment method", value: "Practice wallet", options: ["Practice wallet", "Mobile Money", "Card", "Cash"] }], action: "Simulate payment" };
const tracking: Screen = { title: "Track your order", description: "Daniel, your sample rider, is on the way. Advance the journey at your own pace.", kind: "tracking", rows: ["Daniel Kato · sample rider", "Pickup confirmed", "Destination: Entebbe Central"], action: "Simulate arrival" };
const handover: Screen = { title: "Confirm handover", description: "Your sample rider has arrived. Check the items before confirming.", rows: ["Sample handover code: 2468", "Everything received in good condition"], action: "Confirm receipt" };
const review: Screen = { title: "Rate your experience", description: "Explore the review controls. Your feedback stays in this practice session.", fields: [{ label: "Rating", value: "5 stars", options: ["5 stars", "4 stars", "3 stars", "2 stars", "1 star"] }, { label: "Review", value: "Friendly and on time.", multiline: true }], action: "Submit sample review" };
const locationFields: Field[] = [{ label: "Pickup", value: "Entebbe Central", options: ["Entebbe Central", "Kitoro Market", "Lakeside Gardens"] }, { label: "Destination", value: "Lakeside Gardens", options: ["Lakeside Gardens", "Entebbe Airport", "Kitoro Market"] }];

function ride(id: string, title: string, vehicle: string, amount: string, extra?: Field[]): Journey {
  return { id, category: "Ride", title, description: `Explore a ${title.toLowerCase()} booking from pickup to arrival.`, amount, screens: [
    { title: "Where are you going?", description: "Choose sample places or type a fictional location.", fields: [...locationFields, ...(extra ?? [])], action: "See available rides" },
    { title: "Choose your ride", description: "Sample availability for this UI demonstration.", fields: [{ label: "Vehicle", value: vehicle, options: [vehicle, `${vehicle} · alternative driver`] }], rows: ["Daniel Kato · 4.9 stars", "Pickup in about 5 minutes", `Illustrative fare: ${amount}`], action: "Review booking" },
    payment,
    { title: "Driver assigned", description: "See how your pickup appears after a driver accepts.", rows: ["Daniel Kato", vehicle, "Sample plate: UBM 314A", "Sample trip PIN: 2468"], action: "Simulate driver arrival" },
    { title: "Your ride", description: "You are on the way to your sample destination.", kind: "tracking", rows: ["Trip started", "Share trip preview available in Account → Safety & trip sharing"], action: "Simulate arrival" }, review,
  ] };
}
function shop(id: string, title: string, seller: string, items: string[], amount: string): Journey {
  return { id, category: "Buy & eat", title, description: `Browse ${title.toLowerCase()}, build a basket and follow delivery.`, amount, screens: [
    { title: `Browse ${title.toLowerCase()}`, description: seller, fields: [{ label: "Choose an item", value: items[0], options: items }], action: "View item" },
    { title: "Item details", description: "Review your sample selection and customise it.", fields: [{ label: "Quantity", value: "1", options: ["1", "2", "3"] }, { label: "Notes", value: "Please pack carefully.", multiline: true }], rows: ["Sample item in stock", `Illustrative basket total: ${amount}`], action: "Add to basket" },
    { title: "Your basket", description: "Your chosen item, quantity and notes appear in the summary below.", fields: [{ label: "Delivery address", value: "Entebbe Central" }, { label: "Fulfilment", value: "Delivery", options: ["Delivery", "Collect myself"] }], action: "Continue to checkout" },
    payment, tracking, handover, review,
  ] };
}
function service(id: string, title: string, options: string[]): Journey {
  return { id, category: "Work & services", title, description: `Find a sample provider and explore a ${title.toLowerCase()} request.`, amount: "UGX 35,000", screens: [
    { title: `Request ${title.toLowerCase()}`, description: "Describe the work using fictional details.", fields: [{ label: "Service", value: options[0], options }, { label: "Location", value: "Entebbe Central" }, { label: "Preferred visit", value: "Tomorrow, 10:00 AM" }, { label: "Request details", value: "Please bring the necessary equipment.", multiline: true }], action: "Find a provider" },
    { title: "Choose a provider", description: "Compare fictional provider profiles.", fields: [{ label: "Provider", value: "Sarah · 4.9 stars", options: ["Sarah · 4.9 stars", "Peter · 4.8 stars"] }], rows: ["Sample experience: 3 years", "Illustrative quote: UGX 35,000"], action: "Review request" }, payment,
    { title: "Visit confirmed", description: "Your provider has accepted the sample request.", rows: ["Visit scheduled", "No one is contacted"], action: "Simulate work started" },
    { title: "Review completed work", description: "Inspect the sample outcome before approving it.", fields: [{ label: "Work accepted", value: "Yes", options: ["Yes", "Request a correction"] }], action: "Confirm sample work" }, review,
  ] };
}
function simple(id: string, category: Category, title: string, description: string, screens: Screen[]): Journey {
  return { id, category, title, description, screens };
}

export const JOURNEYS: Journey[] = [
  ride("boda", "Boda", "Boda motorcycle", "UGX 5,000"),
  ride("car", "Peebee Car", "Toyota Wish · Convenient", "UGX 18,000"),
  ride("carpool", "Rideshare", "Shared car · 2 seats available", "UGX 8,000", [{ label: "Seats", value: "1", options: ["1", "2"] }]),
  simple("selfdrive", "Ride", "Selfdrive", "Explore vehicle rental, collection checks and return.", [
    { title: "Choose a rental", description: "Fictional vehicles available for a self drive preview.", fields: [{ label: "Vehicle", value: "Toyota Corolla", options: ["Toyota Corolla", "Toyota RAV4"] }, { label: "Rental dates", value: "Tomorrow to the following day" }], rows: ["Illustrative rental: UGX 120,000", "Sample collection: Entebbe Central"], action: "Review rental" }, payment,
    { title: "Collect your vehicle", description: "Preview the licence and vehicle condition checks without uploading any documents.", fields: [{ label: "Document preview", value: "Sample driving licence" }, { label: "Condition check", value: "Vehicle checked", options: ["Vehicle checked", "Record sample damage"] }], action: "Simulate collection" },
    { title: "Return your vehicle", description: "Review the sample return checklist.", fields: [{ label: "Return condition", value: "Same condition", options: ["Same condition", "Report sample damage"] }], rows: ["Keys returned", "Sample return inspection complete"], action: "Complete rental preview" },
  ]),
  ride("move", "Move", "Pickup truck", "UGX 75,000", [{ label: "Load details", value: "One sofa and two boxes" }]),
  ride("vip", "VIP", "Executive sedan with chauffeur", "UGX 150,000", [{ label: "Occasion", value: "Airport collection" }]),
  ride("ambulance", "Ambulance", "Sample patient transport vehicle", "UGX 60,000", [{ label: "Transport notes", value: "Fictional patient transfer only" }]),
  simple("taxipress", "Ride", "Taxipress", "Choose a route, reserve a seat and preview your ticket.", [
    { title: "Choose a route", description: "Sample departures from Entebbe.", fields: [{ label: "Route", value: "Entebbe → Kampala", options: ["Entebbe → Kampala", "Kampala → Entebbe"] }, { label: "Departure", value: "Next sample departure", options: ["Next sample departure", "Later sample departure"] }], action: "Choose a taxi" },
    { title: "Reserve a seat", description: "View the sample queue and seat selection.", fields: [{ label: "Seat", value: "Window · 4", options: ["Window · 4", "Aisle · 5"] }, { label: "Luggage", value: "Small bag", options: ["Small bag", "Large bag"] }, { label: "Assistance", value: "None", options: ["None", "Boarding assistance"] }], rows: ["Sample fare: UGX 8,000", "Taxi: UBA 246P"], action: "Review reservation" }, payment,
    { title: "Your ticket", description: "A visual ticket preview. This cannot be used for travel.", rows: ["PRACTICE TICKET · NOT VALID FOR TRAVEL", "Ticket: DEMO-2468", "Board at Entebbe Central"], action: "Simulate boarding" }, review,
  ]),
  shop("shopping-list", "Shopping list", "A practice rider shops at Kitoro Market.", ["Rice, cooking oil and tomatoes", "Fruit and vegetables", "Household essentials"], "UGX 32,000"),
  shop("groceries", "Groceries", "Lakeside Mart · fictional store", ["Fresh fruit basket", "Rice 2 kg", "Milk 1 litre"], "UGX 24,000"),
  shop("stores", "Stores & products", "Lakeside Store · fictional marketplace", ["Canvas backpack", "Desk lamp", "Reusable bottle"], "UGX 45,000"),
  shop("deals", "Deals & nearby stores", "Sample nearby offers · Entebbe", ["Weekend essentials bundle", "Fruit basket offer", "School supplies bundle"], "UGX 28,000"),
  simple("cart", "Buy & eat", "Cart & saved lists", "Edit a basket, save a sample list and preview reordering.", [
    { title: "Your sample basket", description: "Review fictional items before checkout.", fields: [{ label: "Item", value: "Rice 2 kg", options: ["Rice 2 kg", "Cooking oil", "Tomatoes"] }, { label: "Quantity", value: "2", options: ["1", "2", "3"] }, { label: "Basket action", value: "Save as a list", options: ["Save as a list", "Remove item", "Reorder sample basket", "Checkout"] }], action: "Update sample basket" },
    { title: "Saved list preview", description: "The selected basket action is reflected in your summary.", fields: [{ label: "List name", value: "Weekly essentials" }, { label: "Promo code preview", value: "DEMO-OFFER" }], action: "Review saved list" }, payment,
  ]),
  simple("guest", "Buy & eat", "Guest checkout", "Explore a guest order, verification and tracking without signing in.", [
    { title: "Guest order details", description: "Use the provided fictional guest contact.", fields: [{ label: "Guest name", value: "Amina (sample)" }, { label: "Contact preview", value: "Fictional guest contact" }, { label: "Delivery address", value: "Entebbe Central" }], action: "Preview verification" },
    { title: "Verify guest contact", description: "No message is sent. The sample code is 2468.", fields: [{ label: "Sample code", value: "2468" }], action: "Simulate verification" }, payment, tracking, handover,
  ]),
  shop("restaurants", "Restaurants", "Lakeview Kitchen · fictional restaurant", ["Chicken and rice", "Vegetable pilau", "Grilled tilapia"], "UGX 25,000"),
  shop("kitchens", "Kitchens", "Amina's Home Kitchen · fictional business", ["Home cooked lunch", "Family supper", "Vegetarian bowl"], "UGX 18,000"),
  shop("streetfood", "Streetfood", "Kitoro Snacks · fictional business", ["Rolex", "Roasted maize", "Chapati and beans"], "UGX 8,000"),
  shop("juices", "Juices", "Lakeside Juice Bar · fictional business", ["Passion fruit juice", "Mango smoothie", "Pineapple juice"], "UGX 12,000"),
  shop("bakeries", "Bakeries", "Sunrise Bakery · fictional business", ["Bread loaf", "Birthday cake", "Cupcake box"], "UGX 20,000"),
  { ...shop("pharmacy", "Pharmacy", "Sample pharmacy · fictional catalogue", ["First aid supplies", "Personal care kit", "Prescription request preview"], "UGX 15,000"), screens: [
    { title: "Choose pharmacy items", description: "Explore the dispensing request UI with fictional details. This does not provide medical advice.", fields: [{ label: "Request", value: "First aid supplies", options: ["First aid supplies", "Personal care kit", "Prescription request preview"] }, { label: "Prescription preview", value: "Sample prescription attached", options: ["Sample prescription attached", "No prescription required for sample item"] }], action: "Review pharmacist response" },
    { title: "Pharmacist review", description: "A simulated pharmacist has reviewed the sample request.", rows: ["Sample item available", "Illustrative total: UGX 15,000"], action: "Accept sample quote" }, payment, tracking, handover,
  ] },
  simple("substitution", "Buy & eat", "Substitutions & approvals", "Try the approval screen when a shopping item is unavailable.", [
    { title: "Item unavailable", description: "Your practice rider suggests an alternative.", rows: ["Requested: rice 2 kg", "Alternative: another sample brand, same size"], fields: [{ label: "Your decision", value: "Approve alternative", options: ["Approve alternative", "Remove item", "Ask rider for another option"] }], action: "Send sample decision" },
    { title: "List updated", description: "Your decision is shown in the summary below.", action: "Complete approval preview" },
  ]),
  simple("parcel", "Deliver", "Send a parcel", "Enter sender and recipient details and simulate delivery.", [
    { title: "Parcel details", description: "Use fictional contact and parcel details.", fields: [...locationFields, { label: "Recipient name", value: "Amina (sample)" }, { label: "Parcel contents", value: "A box of books" }], action: "Review delivery" }, payment, tracking, handover, review,
  ]),
  simple("concierge", "Deliver", "Concierge errand", "Ask a sample rider to collect and deliver an item.", [
    { title: "Describe your errand", description: "Preview a custom collection request.", fields: [...locationFields, { label: "Instructions", value: "Collect a labelled envelope at reception.", multiline: true }], action: "Review sample request" }, payment, tracking, handover,
  ]),
  service("clean", "Cleaning", ["Home cleaning", "Office cleaning"]),
  service("laundry", "Laundry", ["Wash and fold", "Ironing", "Dry cleaning"]),
  service("fix", "Repairs", ["Plumbing", "Electrical work", "Appliance repair"]),
  service("work", "Book a worker", ["Gardening", "Moving assistance", "General help"]),
  simple("hire", "Work & services", "Hire & jobs", "Search jobs, apply, post work and explore contracts.", [
    { title: "Explore Hire", description: "Choose the part of Hire you want to practise.", fields: [{ label: "Activity", value: "Apply for a job", options: ["Apply for a job", "Post a job", "Find a worker", "Manage a contract", "Preview membership plans"] }], rows: ["Sample job: Shop assistant · Entebbe", "Sample worker: Sarah · Customer service"], action: "Open sample details" },
    { title: "Job & profile details", description: "Edit a fictional application or work brief.", fields: [{ label: "Title", value: "Shop assistant" }, { label: "Experience or requirements", value: "Customer service and stock taking.", multiline: true }], action: "Review submission" },
    { title: "Review Hire activity", description: "See the details before submitting the sample activity.", rows: ["Sample contract: pending agreement", "Sample plan: displayed for exploration only"], action: "Submit sample activity" },
    { title: "Track progress", description: "Explore how updates appear after submission.", fields: [{ label: "Status preview", value: "Shortlisted", options: ["Shortlisted", "Interview scheduled", "Contract active", "Milestone approved"] }], action: "Complete Hire preview" },
  ]),
  simple("spaces", "Work & services", "Spaces", "Browse a sample space and request a booking.", [
    { title: "Find a space", description: "Fictional spaces near Entebbe.", fields: [{ label: "Space", value: "Lakeside meeting room", options: ["Lakeside meeting room", "Shared office desk", "Community event hall"] }, { label: "Date and time", value: "Tomorrow, 2:00 PM" }], action: "Review sample space" }, payment,
    { title: "Booking preview", description: "Your sample booking is confirmed within this UI.", rows: ["Access instructions: meet sample host at reception"], action: "Finish booking preview" },
  ]),
  simple("course", "Learn", "Courses & study", "Browse a course, study a lesson, try a quiz and view a certificate.", [
    { title: "Find a course", description: "Fictional learning catalogue.", fields: [{ label: "Course", value: "Everyday business skills", options: ["Everyday business skills", "Foundations: reading", "Academy: mathematics", "Compass: career planning", "Skills: woodworking", "Sprouts: shapes"] }], action: "View course" },
    { title: "Course overview", description: "Preview the sample syllabus, tutor and enrolment.", rows: ["Tutor: Sarah (sample)", "Lesson: Planning your day", "Practice enrolment: no charge"], action: "Enrol in sample course" },
    { title: "Planning your day", description: "A useful plan lists the tasks you need to finish, then places the most important first.", kind: "lesson", fields: [{ label: "What should you do first?", value: "Prioritise the important tasks", options: ["Prioritise the important tasks", "Start every task at once"] }], action: "Check sample answer" },
    { title: "Lesson feedback", description: "Prioritising important tasks is the sample answer. You can go back and try again.", fields: [{ label: "Tutor question", value: "How can I plan a busy morning?", multiline: true }], action: "Preview tutor response" },
    { title: "Study complete", description: "Start with your most important task and allow time for a break.", rows: ["Sample progress: lesson complete", "Certificate preview: Amina · Everyday business skills", "PRACTICE CERTIFICATE · NOT AN ACCREDITED AWARD"], action: "Finish sample study" },
  ]),
  simple("classroom", "Learn", "Classroom & live lessons", "Try classroom, attendance, homework and school messaging screens.", [
    { title: "Your classroom", description: "A fictional classroom with sample activities.", fields: [{ label: "Activity", value: "Join a live lesson", options: ["Join a live lesson", "Submit homework", "View timetable", "Review report card", "Parent sign-off", "School fees preview"] }], rows: ["Sample lesson: Introduction to fractions", "Tutor: Mr. Kato"], action: "Open activity" },
    { title: "Class activity", description: "Classroom preview only. No camera, microphone or external meeting is opened.", fields: [{ label: "Participation", value: "Raise hand", options: ["Raise hand", "Send a question", "Preview homework attachment"] }, { label: "Message", value: "Please explain the first example.", multiline: true }], action: "Simulate participation" },
    { title: "Class update", description: "Your sample participation is acknowledged.", rows: ["Attendance: present in preview", "Homework: sample submission received", "School message: Thank you for joining."], action: "Finish classroom preview" },
  ]),
  simple("creator", "Learn", "Create a course", "Explore course drafting, lesson editing and a private study preview.", [
    { title: "Course draft", description: "Build a fictional course outline.", fields: [{ label: "Course title", value: "Getting started with gardening" }, { label: "Lesson text", value: "Begin by choosing a sunny space and preparing the soil.", multiline: true }], action: "Preview outline" },
    { title: "Lesson editor", description: "Explore lesson and resource controls without uploading files.", fields: [{ label: "Resource preview", value: "Sample PDF worksheet", options: ["Sample PDF worksheet", "Sample video", "Sample audio", "Sample slide deck"] }, { label: "Quiz prompt", value: "Where should you start your garden?" }], action: "Open private study preview" },
    { title: "Private study preview", description: "Your sample draft is ready to explore. Publishing here is a visual simulation.", action: "Simulate publishing" },
  ]),
  simple("tv", "Discover", "TV & live video", "Browse sample programmes and explore viewer controls.", [
    { title: "Choose a programme", description: "A still preview replaces streaming and video providers.", fields: [{ label: "Programme", value: "Peebee community stories", options: ["Peebee community stories", "TV Learn: business basics", "Live shop demonstration"] }], action: "Open programme" },
    { title: "Programme preview", description: "Sample presenter: Welcome to our community programme.", fields: [{ label: "Viewer action", value: "Follow channel", options: ["Follow channel", "Like programme", "Open sample product", "Send a comment"] }, { label: "Comment", value: "Enjoying the programme!" }], action: "Apply sample action" },
  ]),
  simple("spotlight", "Discover", "Spotlight & channels", "Explore posts, reactions, comments and channel subscriptions.", [
    { title: "Your sample feed", description: "Lakeview Kitchen: Today's fresh lunch is ready!", fields: [{ label: "Feed filter", value: "All", options: ["All", "Food", "Stores", "Creators", "Community"] }, { label: "Action", value: "Like post", options: ["Like post", "Follow channel", "Subscribe", "Share preview", "Report post"] }], action: "View sample post" },
    { title: "Post & comments", description: "Amina: Looks delicious! · Lakeview Kitchen: Thank you!", fields: [{ label: "Your comment", value: "What is on the menu today?", multiline: true }], action: "Send sample comment" },
  ]),
  simple("studio", "Discover", "Creator studio", "Draft posts, preview a broadcast, manage members and inspect earnings.", [
    { title: "Your studio", description: "Fictional channel: Amina's Entebbe.", fields: [{ label: "Studio activity", value: "Create a post", options: ["Create a post", "Preview broadcast", "Channel profile", "Memberships", "Causes", "Earnings and withdrawal"] }], action: "Open studio activity" },
    { title: "Prepare content", description: "No files, camera, microphone or streaming service are accessed.", fields: [{ label: "Title", value: "A walk around Entebbe" }, { label: "Content", value: "Welcome to our sample community update.", multiline: true }, { label: "Media preview", value: "Sample image", options: ["Sample image", "Sample video", "Text only"] }], action: "Preview content" },
    { title: "Content preview", description: "Review your sample content before publishing.", rows: ["Sample members: 24", "Illustrative creator earnings: UGX 40,000"], action: "Simulate publishing" },
  ]),
  simple("give", "Discover", "Give & causes", "Read a sample cause and simulate a contribution.", [
    { title: "Community library", description: "A fictional fundraiser for books and reading spaces.", fields: [{ label: "Contribution", value: "UGX 10,000", options: ["UGX 5,000", "UGX 10,000", "UGX 20,000"] }, { label: "Message", value: "Happy reading!" }], action: "Review contribution" }, payment,
    { title: "Contribution receipt", description: "Your practice contribution is complete.", rows: ["DEMO RECEIPT · NO FUNDS TRANSFERRED"], action: "Finish contribution preview" },
  ]),
  ...["Add money", "Send money", "Withdraw", "Shared wallets", "Travel allowances", "Transactions & receipts"].map((title, i) => simple(`wallet-${i}`, "Wallet", title, `Explore ${title.toLowerCase()} using a fictional balance.`, [
    { title, description: "Practice balance: UGX 100,000. Amounts are illustrative.", fields: [{ label: "Amount", value: "UGX 10,000" }, { label: "Destination or wallet", value: "Amina's sample wallet", options: ["Amina's sample wallet", "Sample Mobile Money", "Family practice wallet"] }, { label: "Reference", value: "Practice transaction" }], action: "Review sample transaction" },
    { title: "Confirm transaction", description: "Review the amount and destination in the summary below.", fields: [{ label: "Confirmation", value: "Confirm", options: ["Confirm", "Cancel"] }], action: "Simulate transaction" },
    { title: "Sample receipt", description: "The transaction has been simulated within this UI.", rows: ["Reference: DEMO-WALLET", "No real balance changed"], action: "Close receipt" },
  ])),
  simple("chat", "Account", "Messages & calls", "Try conversation and call controls without contacting anyone.", [
    { title: "Messages", description: "Daniel (sample): I am on my way to the pickup.", kind: "chat", fields: [{ label: "Message", value: "Thank you. I am near the entrance.", multiline: true }], action: "Send sample message" },
    { title: "Call preview", description: "Daniel is shown as connected in this visual preview. No calling service is used.", fields: [{ label: "Call control", value: "Mute", options: ["Mute", "Speaker", "End call"] }], action: "End sample call" },
  ]),
  simple("signin", "Account", "Sign in & verification", "Explore registration, sign in, verification and recovery screens.", [
    { title: "Account access preview", description: "Use fictional details only. No credentials are requested or saved.", fields: [{ label: "Access flow", value: "Create an account", options: ["Create an account", "Sign in", "Recover access", "Verify contact"] }, { label: "Sample name", value: "Amina (practice)" }, { label: "Sample email", value: "amina@example.test" }], action: "Continue sample access" },
    { title: "Verification preview", description: "A sample code is shown instead of sending a message.", fields: [{ label: "Sample verification code", value: "2468" }], action: "Simulate account access" },
  ]),
  simple("order-history", "Account", "Orders, tracking & receipts", "Open a fictional order, follow its status and inspect its receipt.", [
    { title: "Your sample orders", description: "Rice, oil and tomatoes · UGX 32,000 · sample order.", fields: [{ label: "Order view", value: "Active order", options: ["Active order", "Past orders", "Saved shopping lists", "Receipt"] }], action: "Open sample order" }, tracking, handover,
    { title: "Order receipt", description: "Sample receipt: DEMO-ORDER. No document is downloaded or saved.", rows: ["Sample goods: UGX 27,000", "Sample delivery: UGX 5,000", "Illustrative total: UGX 32,000"], action: "Close sample receipt" },
  ]),
  simple("profile", "Account", "Profile & saved places", "Edit a fictional profile and sample address.", [
    { title: "Your sample profile", description: "These details belong only to the practice persona.", fields: [{ label: "Name", value: "Amina (practice)" }, { label: "Saved place", value: "Home · Entebbe Central" }, { label: "Address instructions", value: "Meet at the main gate.", multiline: true }], action: "Preview profile changes" },
    { title: "Profile updated", description: "Your sample changes appear in the summary. They disappear on refresh.", action: "Finish profile preview" },
  ]),
  simple("settings", "Account", "Settings & security", "Explore preferences and security forms with sample details.", [
    { title: "Practice preferences", description: "These selections affect this preview only.", fields: [{ label: "Language", value: "English", options: ["English", "Luganda", "Swahili"] }, { label: "Appearance", value: "Light", options: ["Light", "Dark", "Automatic"] }, { label: "Security preview", value: "Password change", options: ["Password change", "Two factor authentication", "Active sessions", "Notification preferences"] }], action: "Review preferences" },
    { title: "Security preview", description: "Sample verification code: 2468. Do not enter real credentials.", fields: [{ label: "Sample verification code", value: "2468" }], action: "Simulate verification" },
  ]),
  simple("safety", "Account", "Safety & trip sharing", "Preview a shared trip, trusted contact and safety report.", [
    { title: "Your safety options", description: "Practice only. This screen does not request help or contact emergency services.", fields: [{ label: "Safety action", value: "Share trip preview", options: ["Share trip preview", "Trusted contact", "Report a safety concern"] }, { label: "Contact", value: "Sarah (fictional contact)" }], action: "Open safety preview" },
    { title: "Shared trip preview", description: "Your fictional contact would see this sample trip status.", rows: ["Daniel · sample driver", "Entebbe Central → Lakeside Gardens", "Trip in progress"], action: "Finish safety preview" },
  ]),
  simple("support", "Account", "Help & disputes", "Submit a sample support request and follow its status.", [
    { title: "How can we help?", description: "Explore the support form with a fictional order.", fields: [{ label: "Topic", value: "Order issue", options: ["Order issue", "Payment question", "Missing item", "Refund request", "Report a concern"] }, { label: "Details", value: "An item was missing from my sample order.", multiline: true }], action: "Submit sample request" },
    { title: "Support request", description: "Sample reference: HELP-DEMO. Nothing is sent to a support team.", fields: [{ label: "Status preview", value: "Under review", options: ["Under review", "More information needed", "Resolved", "Sample refund issued"] }], action: "Finish support preview" },
  ]),
  simple("notifications", "Account", "Notifications", "Open and manage fictional app notifications.", [
    { title: "Your notifications", description: "Daniel accepted your sample ride. Your sample order is ready.", fields: [{ label: "Notification", value: "Ride accepted", options: ["Ride accepted", "Order ready", "Wallet receipt", "Class reminder"] }, { label: "Action", value: "Mark as read", options: ["Mark as read", "Dismiss", "Preview notification settings"] }], action: "Apply notification action" },
  ]),
];

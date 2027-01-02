-- CreateTable
CREATE TABLE IF NOT EXISTS "Residence" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "logo" TEXT,
    "neighborhood" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "joinCode" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "seuilInvites" INTEGER NOT NULL DEFAULT 20,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Logement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "residenceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'VILLA',
    "qrHouseCode" TEXT NOT NULL,
    "qrSuspended" BOOLEAN NOT NULL DEFAULT false,
    "ownerName" TEXT,
    "ownerPhone" TEXT,
    "ownerEmail" TEXT,
    "address" TEXT,
    "absenceActive" BOOLEAN NOT NULL DEFAULT false,
    "absenceStart" DATETIME,
    "absenceEnd" DATETIME,
    "latitude" REAL,
    "longitude" REAL,
    "bookingBlockedUntil" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Logement_residenceId_fkey" FOREIGN KEY ("residenceId") REFERENCES "Residence" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "phone" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "passwordHash" TEXT,
    "photo" TEXT,
    "role" TEXT NOT NULL DEFAULT 'RESIDENT',
    "civility" TEXT,
    "residenceId" TEXT,
    "isVerified" BOOLEAN NOT NULL DEFAULT false,
    "blocked" BOOLEAN NOT NULL DEFAULT false,
    "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
    "lastLoginAt" DATETIME,
    "deletedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "User_residenceId_fkey" FOREIGN KEY ("residenceId") REFERENCES "Residence" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Setting" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Subscription" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "residenceId" TEXT NOT NULL,
    "plan" TEXT NOT NULL DEFAULT 'STANDARD',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "startsAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Subscription_residenceId_fkey" FOREIGN KEY ("residenceId") REFERENCES "Residence" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LogementMember" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "logementId" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'RESIDENT',
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "dateNaissance" DATETIME,
    "sortieSeuleAutorisee" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LogementMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "LogementMember_logementId_fkey" FOREIGN KEY ("logementId") REFERENCES "Logement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Session" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "token" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "OtpCode" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "phone" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "consumed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "scan_legacy" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "logementId" TEXT NOT NULL,
    "userId" TEXT,
    "invitationId" TEXT,
    "personName" TEXT NOT NULL,
    "personType" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "scannedById" TEXT,
    "scannedByName" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "scan_legacy_logementId_fkey" FOREIGN KEY ("logementId") REFERENCES "Logement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "scan_legacy_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "scan_legacy_invitationId_fkey" FOREIGN KEY ("invitationId") REFERENCES "Invitation" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Invitation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "logementId" TEXT NOT NULL,
    "guestName" TEXT NOT NULL,
    "phone" TEXT,
    "qrCode" TEXT NOT NULL,
    "codeSecours" TEXT,
    "type" TEXT NOT NULL DEFAULT 'GUEST',
    "startAt" DATETIME NOT NULL,
    "endAt" DATETIME NOT NULL,
    "maxUses" INTEGER NOT NULL DEFAULT 1,
    "usedCount" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "plate" TEXT,
    "persons" INTEGER NOT NULL DEFAULT 1,
    "vehicleAccess" BOOLEAN NOT NULL DEFAULT false,
    "entryAt" DATETIME,
    "exitAt" DATETIME,
    "revokedAt" DATETIME,
    "batchId" TEXT,
    "batchLabel" TEXT,
    "whatsappSentAt" DATETIME,
    "whatsappStatus" TEXT,
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Invitation_logementId_fkey" FOREIGN KEY ("logementId") REFERENCES "Logement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "VisiteurSansQr" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "residenceId" TEXT NOT NULL,
    "logementId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "type" TEXT NOT NULL DEFAULT 'GUEST',
    "motif" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "guardId" TEXT,
    "guardName" TEXT,
    "validatedById" TEXT,
    "validatedByName" TEXT,
    "validatedAt" DATETIME,
    "enteredAt" DATETIME,
    "scanId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VisiteurSansQr_residenceId_fkey" FOREIGN KEY ("residenceId") REFERENCES "Residence" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "VisiteurSansQr_logementId_fkey" FOREIGN KEY ("logementId") REFERENCES "Logement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Service" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "category" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "zone" TEXT NOT NULL,
    "specialty" TEXT,
    "houseCall" BOOLEAN NOT NULL DEFAULT false,
    "rating" REAL NOT NULL DEFAULT 0,
    "ratingCount" INTEGER NOT NULL DEFAULT 0,
    "address" TEXT,
    "distanceKm" REAL NOT NULL DEFAULT 0,
    "dutyPeriod" TEXT,
    "isOnDuty" BOOLEAN NOT NULL DEFAULT false,
    "priceRange" TEXT,
    "available" BOOLEAN NOT NULL DEFAULT true,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "commission" REAL,
    "userId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Service_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Announcement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "residenceId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Announcement_residenceId_fkey" FOREIGN KEY ("residenceId") REFERENCES "Residence" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Report" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "residenceId" TEXT NOT NULL,
    "logementId" TEXT,
    "authorId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "photo" TEXT,
    "status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Report_residenceId_fkey" FOREIGN KEY ("residenceId") REFERENCES "Residence" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Report_logementId_fkey" FOREIGN KEY ("logementId") REFERENCES "Logement" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Report_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ShoppingItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "logementId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ShoppingItem_logementId_fkey" FOREIGN KEY ("logementId") REFERENCES "Logement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Notification" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'INFO',
    "read" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Espace" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "residenceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "icon" TEXT NOT NULL DEFAULT 'Waves',
    "capacity" INTEGER NOT NULL DEFAULT 1,
    "openHour" INTEGER NOT NULL DEFAULT 8,
    "closeHour" INTEGER NOT NULL DEFAULT 22,
    "slotMinutes" INTEGER NOT NULL DEFAULT 120,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Espace_residenceId_fkey" FOREIGN KEY ("residenceId") REFERENCES "Residence" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Reservation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "espaceId" TEXT NOT NULL,
    "logementId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "startMin" INTEGER NOT NULL,
    "endMin" INTEGER NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'CONFIRMED',
    "qrCode" TEXT NOT NULL,
    "checkedIn" BOOLEAN NOT NULL DEFAULT false,
    "reminderSent" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Reservation_espaceId_fkey" FOREIGN KEY ("espaceId") REFERENCES "Espace" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Reservation_logementId_fkey" FOREIGN KEY ("logementId") REFERENCES "Logement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ReservationScan" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "reservationId" TEXT NOT NULL,
    "scannedById" TEXT NOT NULL,
    "scannedByName" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReservationScan_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Classified" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "residenceId" TEXT NOT NULL,
    "logementId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "categorie" TEXT NOT NULL,
    "titre" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "prix" INTEGER,
    "photos" TEXT NOT NULL DEFAULT '[]',
    "statut" TEXT NOT NULL DEFAULT 'ACTIVE',
    "reportedBy" TEXT NOT NULL DEFAULT '[]',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL,
    "renewedCount" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "Classified_logementId_fkey" FOREIGN KEY ("logementId") REFERENCES "Logement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Classified_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "StaffMember" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "residenceId" TEXT NOT NULL,
    "ownerLogementId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "type" TEXT NOT NULL DEFAULT 'FEMME_DE_MENAGE',
    "qrCode" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "photo" TEXT,
    "idNumber" TEXT,
    "startDate" DATETIME,
    "monthlySalary" REAL,
    "advancesPaid" REAL NOT NULL DEFAULT 0,
    "recupereEnfant" BOOLEAN NOT NULL DEFAULT false,
    "whatsappCardSentAt" DATETIME,
    "whatsappCardStatus" TEXT,
    "retiredAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StaffMember_ownerLogementId_fkey" FOREIGN KEY ("ownerLogementId") REFERENCES "Logement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "StaffException" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "staffId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "startMin" INTEGER NOT NULL,
    "endMin" INTEGER NOT NULL,
    "note" TEXT,
    CONSTRAINT "StaffException_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "StaffMember" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "StaffAssignment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "staffId" TEXT NOT NULL,
    "logementId" TEXT NOT NULL,
    "days" TEXT NOT NULL DEFAULT '1,2,3,4,5',
    "startHour" INTEGER NOT NULL DEFAULT 8,
    "endHour" INTEGER NOT NULL DEFAULT 18,
    "startMinute" INTEGER NOT NULL DEFAULT 0,
    "endMinute" INTEGER NOT NULL DEFAULT 0,
    "toleranceBefore" INTEGER NOT NULL DEFAULT 30,
    "toleranceAfter" INTEGER NOT NULL DEFAULT 30,
    CONSTRAINT "StaffAssignment_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "StaffMember" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "StaffAssignment_logementId_fkey" FOREIGN KEY ("logementId") REFERENCES "Logement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "StaffHoraire" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "staffId" TEXT NOT NULL,
    "logementId" TEXT NOT NULL,
    "entree" DATETIME NOT NULL,
    "sortie" DATETIME,
    "alerte" TEXT NOT NULL DEFAULT '[]',
    "notified" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "StaffHoraire_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "StaffMember" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "StaffHoraire_logementId_fkey" FOREIGN KEY ("logementId") REFERENCES "Logement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Facture" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "residenceId" TEXT NOT NULL,
    "logementId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "mois" TEXT NOT NULL,
    "label" TEXT,
    "detail" TEXT,
    "montant" INTEGER NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'UNPAID',
    "dateEcheance" DATETIME NOT NULL,
    "relance3" BOOLEAN NOT NULL DEFAULT false,
    "relance0" BOOLEAN NOT NULL DEFAULT false,
    "relance5" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Facture_logementId_fkey" FOREIGN KEY ("logementId") REFERENCES "Logement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Payment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "moyen" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "provider" TEXT,
    "providerSessionId" TEXT,
    "payToken" TEXT,
    "checkoutUrl" TEXT,
    "montant" INTEGER NOT NULL,
    "payePar" TEXT,
    "payerPhone" TEXT,
    "intent" TEXT NOT NULL DEFAULT 'FACTURE',
    "commandeId" TEXT,
    "factureId" TEXT,
    "demandeId" TEXT,
    "coursPrestataireId" TEXT,
    "coursLogementId" TEXT,
    "coursAuthorId" TEXT,
    "coursDate" TEXT,
    "coursStartHour" INTEGER,
    "coursHours" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" DATETIME,
    CONSTRAINT "Payment_commandeId_fkey" FOREIGN KEY ("commandeId") REFERENCES "Commande" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Payment_factureId_fkey" FOREIGN KEY ("factureId") REFERENCES "Facture" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Payment_demandeId_fkey" FOREIGN KEY ("demandeId") REFERENCES "ConciergerieDemande" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ConciergerieDemande" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "residenceId" TEXT NOT NULL,
    "logementId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "category" TEXT,
    "description" TEXT NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'RECUE',
    "prixPropose" INTEGER,
    "devisValide" BOOLEAN NOT NULL DEFAULT false,
    "paye" BOOLEAN NOT NULL DEFAULT false,
    "paymentRef" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ConciergerieDemande_logementId_fkey" FOREIGN KEY ("logementId") REFERENCES "Logement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ConciergerieDemande_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ConciergerieMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "demandeId" TEXT NOT NULL,
    "senderRole" TEXT NOT NULL,
    "senderName" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ConciergerieMessage_demandeId_fkey" FOREIGN KEY ("demandeId") REFERENCES "ConciergerieDemande" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CoursPrestataire" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "residenceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "photo" TEXT,
    "categories" TEXT NOT NULL,
    "pricePerHour" INTEGER NOT NULL DEFAULT 5000,
    "bio" TEXT,
    "disponibilites" TEXT NOT NULL DEFAULT '{}',
    "isValidated" BOOLEAN NOT NULL DEFAULT false,
    "commission" REAL,
    "rating" REAL NOT NULL DEFAULT 0,
    "ratingCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CoursReservation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "prestataireId" TEXT NOT NULL,
    "logementId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "startMin" INTEGER NOT NULL,
    "endMin" INTEGER NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'CONFIRMED',
    "qrCode" TEXT NOT NULL,
    "packId" TEXT,
    "paymentRef" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CoursReservation_prestataireId_fkey" FOREIGN KEY ("prestataireId") REFERENCES "CoursPrestataire" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CoursReservation_logementId_fkey" FOREIGN KEY ("logementId") REFERENCES "Logement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CoursAvis" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "reservationId" TEXT NOT NULL,
    "prestataireId" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "authorName" TEXT NOT NULL,
    "logementName" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CoursAvis_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "CoursReservation" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CoursAvis_prestataireId_fkey" FOREIGN KEY ("prestataireId") REFERENCES "CoursPrestataire" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CoursPack" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "logementId" TEXT NOT NULL,
    "prestataireId" TEXT NOT NULL,
    "sessions" INTEGER NOT NULL DEFAULT 10,
    "used" INTEGER NOT NULL DEFAULT 0,
    "price" INTEGER NOT NULL,
    "paymentRef" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CoursPack_logementId_fkey" FOREIGN KEY ("logementId") REFERENCES "Logement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CoursPack_prestataireId_fkey" FOREIGN KEY ("prestataireId") REFERENCES "CoursPrestataire" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SosAlerte" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "residenceId" TEXT NOT NULL,
    "logementId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "message" TEXT,
    "type" TEXT NOT NULL DEFAULT 'SANTE',
    "position" TEXT,
    "statut" TEXT NOT NULL DEFAULT 'ACTIVE',
    "prisEnChargePar" TEXT,
    "prisEnChargeAt" DATETIME,
    "closedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SosAlerte_logementId_fkey" FOREIGN KEY ("logementId") REFERENCES "Logement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "SosAlerte_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SweepState" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "lastRun" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "PushSubscription" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PushSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "MaisonDevice" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "logementId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MaisonDevice_logementId_fkey" FOREIGN KEY ("logementId") REFERENCES "Logement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "MaisonEvenement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "residenceId" TEXT NOT NULL,
    "logementId" TEXT NOT NULL,
    "deviceId" TEXT,
    "deviceType" TEXT,
    "action" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'APP',
    "userName" TEXT,
    "detail" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MaisonEvenement_logementId_fkey" FOREIGN KEY ("logementId") REFERENCES "Logement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MaisonEvenement_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "MaisonDevice" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AssistantMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "action" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AssistantMessage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Boutique" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "residenceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'SUPERETTE',
    "phone" TEXT,
    "address" TEXT,
    "commissionRate" REAL NOT NULL DEFAULT 0.07,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Boutique_residenceId_fkey" FOREIGN KEY ("residenceId") REFERENCES "Residence" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Produit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "boutiqueId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price" INTEGER NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'unité',
    "stock" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Produit_boutiqueId_fkey" FOREIGN KEY ("boutiqueId") REFERENCES "Boutique" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Commande" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "residenceId" TEXT NOT NULL,
    "logementId" TEXT NOT NULL,
    "boutiqueId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'A_CONFIRMER',
    "total" INTEGER NOT NULL,
    "commission" INTEGER NOT NULL,
    "deliveryQrToken" TEXT NOT NULL,
    "deliveryNote" TEXT,
    "paymentRef" TEXT,
    "recurrentId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" DATETIME,
    "deliveredAt" DATETIME,
    CONSTRAINT "Commande_residenceId_fkey" FOREIGN KEY ("residenceId") REFERENCES "Residence" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Commande_logementId_fkey" FOREIGN KEY ("logementId") REFERENCES "Logement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Commande_boutiqueId_fkey" FOREIGN KEY ("boutiqueId") REFERENCES "Boutique" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Commande_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Commande_recurrentId_fkey" FOREIGN KEY ("recurrentId") REFERENCES "CommandeRecurrente" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CommandeLigne" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "commandeId" TEXT NOT NULL,
    "produitId" TEXT,
    "name" TEXT NOT NULL,
    "price" INTEGER NOT NULL,
    "qty" INTEGER NOT NULL,
    CONSTRAINT "CommandeLigne_commandeId_fkey" FOREIGN KEY ("commandeId") REFERENCES "Commande" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CommandeLigne_produitId_fkey" FOREIGN KEY ("produitId") REFERENCES "Produit" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CommandeRecurrente" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "logementId" TEXT NOT NULL,
    "boutiqueId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "items" TEXT NOT NULL,
    "heure" INTEGER NOT NULL DEFAULT 7,
    "jours" TEXT NOT NULL DEFAULT '1,2,3,4,5,6,7',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "nextRunAt" DATETIME,
    "lastCommandeId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CommandeRecurrente_logementId_fkey" FOREIGN KEY ("logementId") REFERENCES "Logement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CommandeRecurrente_boutiqueId_fkey" FOREIGN KEY ("boutiqueId") REFERENCES "Boutique" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Evenement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "residenceId" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'AUTRE',
    "location" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "startMin" INTEGER NOT NULL,
    "endMin" INTEGER,
    "capacity" INTEGER,
    "qrToken" TEXT NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Evenement_residenceId_fkey" FOREIGN KEY ("residenceId") REFERENCES "Residence" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Evenement_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "EvenementInscription" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "evenementId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "logementId" TEXT NOT NULL,
    "qrCode" TEXT NOT NULL,
    "attended" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EvenementInscription_evenementId_fkey" FOREIGN KEY ("evenementId") REFERENCES "Evenement" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "EvenementInscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Groupe" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "residenceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "theme" TEXT NOT NULL DEFAULT 'AUTRE',
    "description" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Groupe_residenceId_fkey" FOREIGN KEY ("residenceId") REFERENCES "Residence" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Groupe_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "GroupeMembre" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "groupId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'MEMBRE',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GroupeMembre_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Groupe" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "GroupeMembre_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Sondage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "residenceId" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "options" TEXT NOT NULL,
    "closesAt" DATETIME,
    "statut" TEXT NOT NULL DEFAULT 'OPEN',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Sondage_residenceId_fkey" FOREIGN KEY ("residenceId") REFERENCES "Residence" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Sondage_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SondageVote" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sondageId" TEXT NOT NULL,
    "optionIndex" INTEGER NOT NULL,
    "userId" TEXT NOT NULL,
    "logementId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SondageVote_sondageId_fkey" FOREIGN KEY ("sondageId") REFERENCES "Sondage" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SondageVote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "SondageVote_logementId_fkey" FOREIGN KEY ("logementId") REFERENCES "Logement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Vehicule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "residenceId" TEXT NOT NULL,
    "logementId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "plate" TEXT NOT NULL,
    "model" TEXT,
    "color" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Vehicule_logementId_fkey" FOREIGN KEY ("logementId") REFERENCES "Logement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Vehicule_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SecuriteEvenement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "residenceId" TEXT NOT NULL,
    "logementId" TEXT,
    "type" TEXT NOT NULL,
    "plate" TEXT,
    "position" TEXT,
    "detail" TEXT,
    "statut" TEXT NOT NULL DEFAULT 'INFO',
    "handledBy" TEXT,
    "handledByName" TEXT,
    "handledAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SecuriteEvenement_residenceId_fkey" FOREIGN KEY ("residenceId") REFERENCES "Residence" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Sejour" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "residenceId" TEXT NOT NULL,
    "logementId" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "locataireName" TEXT NOT NULL,
    "locatairePhone" TEXT,
    "startDate" TEXT NOT NULL,
    "endDate" TEXT NOT NULL,
    "persons" INTEGER NOT NULL DEFAULT 2,
    "wifiCode" TEXT,
    "caution" INTEGER NOT NULL DEFAULT 0,
    "cautionStatut" TEXT,
    "statut" TEXT NOT NULL DEFAULT 'A_VENIR',
    "invitationId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Sejour_logementId_fkey" FOREIGN KEY ("logementId") REFERENCES "Logement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Sejour_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Sejour_invitationId_fkey" FOREIGN KEY ("invitationId") REFERENCES "Invitation" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "EtatDesLieux" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sejourId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "photos" TEXT NOT NULL DEFAULT '[]',
    "note" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EtatDesLieux_sejourId_fkey" FOREIGN KEY ("sejourId") REFERENCES "Sejour" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "organisations" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'CITE',
    "logo" TEXT,
    "neighborhood" TEXT,
    "address" TEXT,
    "latitude" REAL,
    "longitude" REAL,
    "config" TEXT NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" DATETIME,
    "deletedById" TEXT
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "membres_organisation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organisationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'RESIDENT',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "meta" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "membres_organisation_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "membres_organisation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "unites" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organisationId" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'LOGEMENT',
    "name" TEXT NOT NULL,
    "code" TEXT,
    "details" TEXT NOT NULL DEFAULT '{}',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "unites_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "scans" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organisationId" TEXT NOT NULL,
    "uniteId" TEXT,
    "direction" TEXT NOT NULL DEFAULT 'ENTRY',
    "sujetType" TEXT NOT NULL DEFAULT 'RESIDENT',
    "sujetId" TEXT NOT NULL,
    "personName" TEXT NOT NULL,
    "scannerUserId" TEXT,
    "scannerName" TEXT,
    "method" TEXT NOT NULL DEFAULT 'QR_STATIQUE',
    "selfieUrl" TEXT,
    "gpsLat" REAL,
    "gpsLng" REAL,
    "geoOk" BOOLEAN,
    "result" TEXT NOT NULL DEFAULT 'ACCEPTED',
    "reason" TEXT,
    "busId" TEXT,
    "serverTime" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deviceMeta" TEXT NOT NULL DEFAULT '{}',
    "payloadHash" TEXT,
    "prevHash" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "scans_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "scans_uniteId_fkey" FOREIGN KEY ("uniteId") REFERENCES "unites" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "scans_scannerUserId_fkey" FOREIGN KEY ("scannerUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "invites" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organisationId" TEXT NOT NULL,
    "uniteId" TEXT,
    "hostUserId" TEXT,
    "type" TEXT NOT NULL DEFAULT 'VISITEUR',
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "purpose" TEXT,
    "code" TEXT NOT NULL,
    "startAt" DATETIME NOT NULL,
    "endAt" DATETIME NOT NULL,
    "maxUses" INTEGER NOT NULL DEFAULT 1,
    "usedCount" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "sendChannel" TEXT NOT NULL DEFAULT 'IN_APP',
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "invites_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "invites_uniteId_fkey" FOREIGN KEY ("uniteId") REFERENCES "unites" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "invites_hostUserId_fkey" FOREIGN KEY ("hostUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "messages_vocaux" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organisationId" TEXT NOT NULL,
    "senderUserId" TEXT NOT NULL,
    "senderRole" TEXT NOT NULL DEFAULT 'SCHOOL',
    "title" TEXT,
    "durationSec" INTEGER NOT NULL DEFAULT 0,
    "fileUrl" TEXT NOT NULL,
    "broadcast" TEXT NOT NULL DEFAULT 'ALL',
    "targetId" TEXT,
    "listenedBy" TEXT NOT NULL DEFAULT '[]',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "messages_vocaux_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "messages_vocaux_senderUserId_fkey" FOREIGN KEY ("senderUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "reponses_vocales" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "messageId" TEXT NOT NULL,
    "senderUserId" TEXT NOT NULL,
    "durationSec" INTEGER NOT NULL DEFAULT 0,
    "fileUrl" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "reponses_vocales_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "messages_vocaux" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "reponses_vocales_senderUserId_fkey" FOREIGN KEY ("senderUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "annees_scolaires" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organisationId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "annees_scolaires_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "eleves" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organisationId" TEXT NOT NULL,
    "classeId" TEXT NOT NULL,
    "anneeScolaireId" TEXT,
    "matricule" TEXT,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "sexe" TEXT NOT NULL DEFAULT 'F',
    "photoUrl" TEXT,
    "birthDate" TEXT,
    "carteCode" TEXT NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'ACTIF',
    "carteActive" BOOLEAN NOT NULL DEFAULT true,
    "sortieAutonome" BOOLEAN NOT NULL DEFAULT false,
    "allergies" TEXT,
    "urgenceActive" BOOLEAN NOT NULL DEFAULT false,
    "urgenceSource" TEXT,
    "urgenceActiveAt" DATETIME,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "eleves_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "eleves_classeId_fkey" FOREIGN KEY ("classeId") REFERENCES "unites" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "eleves_anneeScolaireId_fkey" FOREIGN KEY ("anneeScolaireId") REFERENCES "annees_scolaires" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "personnes_autorisees" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "eleveId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "relation" TEXT NOT NULL DEFAULT 'AUTRE',
    "phone" TEXT NOT NULL,
    "photoUrl" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "personnes_autorisees_eleveId_fkey" FOREIGN KEY ("eleveId") REFERENCES "eleves" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "tuteurs" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "eleveId" TEXT NOT NULL,
    "userId" TEXT,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "relation" TEXT NOT NULL DEFAULT 'PARENT',
    "photoUrl" TEXT NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "peutRecuperer" BOOLEAN NOT NULL DEFAULT true,
    "urgenceContact" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "tuteurs_eleveId_fkey" FOREIGN KEY ("eleveId") REFERENCES "eleves" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "tuteurs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "declarations_absence" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "eleveId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "motif" TEXT,
    "commentaire" TEXT,
    "declaredByUserId" TEXT,
    "audioUrl" TEXT,
    "photoUrl" TEXT,
    "vueAt" DATETIME,
    "vueByUserId" TEXT,
    "statut" TEXT NOT NULL DEFAULT 'ACTIVE',
    "annuleAt" DATETIME,
    "annulerCantine" BOOLEAN NOT NULL DEFAULT false,
    "annulerBus" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "declarations_absence_eleveId_fkey" FOREIGN KEY ("eleveId") REFERENCES "eleves" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "declarations_absence_declaredByUserId_fkey" FOREIGN KEY ("declaredByUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "alertes_non_arrive" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organisationId" TEXT NOT NULL,
    "eleveId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'OUVERTE',
    "motif" TEXT,
    "note" TEXT,
    "justifAudioUrl" TEXT,
    "triggeredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" DATETIME,
    "resolvedByUserId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "alertes_non_arrive_eleveId_fkey" FOREIGN KEY ("eleveId") REFERENCES "eleves" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "abonnements_cantine" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "eleveId" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'MENSUEL',
    "mois" TEXT,
    "statut" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "abonnements_cantine_eleveId_fkey" FOREIGN KEY ("eleveId") REFERENCES "eleves" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "buses" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organisationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "chauffeur" TEXT,
    "phone" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "buses_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "affectations_bus" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "busId" TEXT NOT NULL,
    "eleveId" TEXT NOT NULL,
    "arret" TEXT,
    CONSTRAINT "affectations_bus_busId_fkey" FOREIGN KEY ("busId") REFERENCES "buses" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "affectations_bus_eleveId_fkey" FOREIGN KEY ("eleveId") REFERENCES "eleves" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "jours_fermeture" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organisationId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "startDate" TEXT NOT NULL,
    "endDate" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "jours_fermeture_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "annonces_ecole" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organisationId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "titre" TEXT NOT NULL,
    "texte" TEXT,
    "imageUrl" TEXT,
    "audioUrl" TEXT,
    "durationSec" INTEGER,
    "syntheseVocale" BOOLEAN NOT NULL DEFAULT false,
    "createdByUserId" TEXT,
    "createdByName" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "annonces_ecole_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "sorties_scolaires" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organisationId" TEXT NOT NULL,
    "classeId" TEXT NOT NULL,
    "classeNom" TEXT NOT NULL,
    "enseignantUserId" TEXT,
    "enseignantNom" TEXT NOT NULL,
    "enseignantPhone" TEXT NOT NULL,
    "enseignantWhatsapp" TEXT NOT NULL DEFAULT '',
    "lieu" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "departMin" INTEGER NOT NULL,
    "retourPrevuMin" INTEGER NOT NULL,
    "prolongationMin" INTEGER NOT NULL DEFAULT 0,
    "statut" TEXT NOT NULL DEFAULT 'PLANIFIEE',
    "departReelAt" DATETIME,
    "retourReelAt" DATETIME,
    "rappelDepartAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sorties_scolaires_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "sorties_participants" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sortieId" TEXT NOT NULL,
    "eleveId" TEXT NOT NULL,
    "elevePrenom" TEXT NOT NULL,
    "eleveNom" TEXT NOT NULL,
    "eleveSexe" TEXT NOT NULL DEFAULT '',
    "eleveClasse" TEXT NOT NULL,
    CONSTRAINT "sorties_participants_sortieId_fkey" FOREIGN KEY ("sortieId") REFERENCES "sorties_scolaires" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "employes" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organisationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "poste" TEXT,
    "salaryType" TEXT NOT NULL DEFAULT 'MENSUEL',
    "salaireBase" INTEGER NOT NULL DEFAULT 0,
    "tauxHeureSup" INTEGER NOT NULL DEFAULT 0,
    "totpSecret" TEXT NOT NULL,
    "selfieRefUrl" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "employes_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "employes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "affectations_employes" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "employeId" TEXT NOT NULL,
    "uniteId" TEXT NOT NULL,
    "days" TEXT NOT NULL DEFAULT '1,2,3,4,5,6',
    "startHour" INTEGER NOT NULL DEFAULT 8,
    "endHour" INTEGER NOT NULL DEFAULT 18,
    CONSTRAINT "affectations_employes_employeId_fkey" FOREIGN KEY ("employeId") REFERENCES "employes" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "affectations_employes_uniteId_fkey" FOREIGN KEY ("uniteId") REFERENCES "unites" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "indisponibilites_employes" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "employeId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'PERMISSION',
    "note" TEXT,
    "createdByUserId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "indisponibilites_employes_employeId_fkey" FOREIGN KEY ("employeId") REFERENCES "employes" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "statut_boutique_jour" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "uniteId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "openedAt" DATETIME,
    "openedByUserId" TEXT,
    "closedAt" DATETIME,
    "closedByUserId" TEXT,
    "statut" TEXT NOT NULL DEFAULT 'FERMEE',
    "alerteOuverture" BOOLEAN NOT NULL DEFAULT false,
    "alerteAbsence" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "statut_boutique_jour_uniteId_fkey" FOREIGN KEY ("uniteId") REFERENCES "unites" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "statut_boutique_jour_openedByUserId_fkey" FOREIGN KEY ("openedByUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "statut_boutique_jour_closedByUserId_fkey" FOREIGN KEY ("closedByUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "periodes_paie" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organisationId" TEXT NOT NULL,
    "mois" TEXT NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'OUVERTE',
    "closedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "periodes_paie_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "lignes_paie" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "periodeId" TEXT NOT NULL,
    "employeId" TEXT NOT NULL,
    "joursTravailles" INTEGER NOT NULL DEFAULT 0,
    "joursAutorises" INTEGER NOT NULL DEFAULT 0,
    "retardMinutes" INTEGER NOT NULL DEFAULT 0,
    "heuresSupMinutes" INTEGER NOT NULL DEFAULT 0,
    "absences" INTEGER NOT NULL DEFAULT 0,
    "montantBase" INTEGER NOT NULL DEFAULT 0,
    "montantSup" INTEGER NOT NULL DEFAULT 0,
    "montantTotal" INTEGER NOT NULL DEFAULT 0,
    "pdfUrl" TEXT,
    CONSTRAINT "lignes_paie_periodeId_fkey" FOREIGN KEY ("periodeId") REFERENCES "periodes_paie" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "lignes_paie_employeId_fkey" FOREIGN KEY ("employeId") REFERENCES "employes" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "abonnements_org" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organisationId" TEXT NOT NULL,
    "plan" TEXT NOT NULL DEFAULT 'STANDARD',
    "uniteLabel" TEXT NOT NULL DEFAULT 'logement',
    "prixUnitaire" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "startsAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "abonnements_org_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "factures_org" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organisationId" TEXT NOT NULL,
    "abonnementId" TEXT,
    "mois" TEXT NOT NULL,
    "montant" INTEGER NOT NULL DEFAULT 0,
    "uniteCount" INTEGER NOT NULL DEFAULT 0,
    "remise" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'IMPAYE',
    "dueAt" DATETIME NOT NULL,
    "payeAt" DATETIME,
    "moyen" TEXT,
    "reference" TEXT,
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "factures_org_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "factures_org_abonnementId_fkey" FOREIGN KEY ("abonnementId") REFERENCES "abonnements_org" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "org_modules" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orgKey" TEXT NOT NULL,
    "moduleKey" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedBy" TEXT,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "module_events" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orgKey" TEXT NOT NULL,
    "orgName" TEXT NOT NULL,
    "product" TEXT NOT NULL,
    "moduleKey" TEXT NOT NULL,
    "moduleLabel" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "prevState" BOOLEAN,
    "newState" BOOLEAN NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "actorName" TEXT NOT NULL,
    "meta" TEXT NOT NULL DEFAULT '{}',
    "serverTime" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "pack_defs" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "slug" TEXT NOT NULL,
    "product" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "priceMonthly" INTEGER NOT NULL DEFAULT 0,
    "priceInstall" INTEGER NOT NULL DEFAULT 0,
    "modules" TEXT NOT NULL DEFAULT '[]',
    "version" INTEGER NOT NULL DEFAULT 1,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "builtin" BOOLEAN NOT NULL DEFAULT false,
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "org_packs" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orgKey" TEXT NOT NULL,
    "packId" TEXT NOT NULL,
    "packSlug" TEXT NOT NULL,
    "packName" TEXT NOT NULL,
    "packVersion" INTEGER NOT NULL,
    "packModules" TEXT NOT NULL DEFAULT '[]',
    "appliedBy" TEXT NOT NULL,
    "appliedByName" TEXT NOT NULL,
    "appliedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LoginLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT,
    "userName" TEXT NOT NULL,
    "role" TEXT,
    "orgId" TEXT,
    "orgName" TEXT,
    "email" TEXT NOT NULL,
    "success" BOOLEAN NOT NULL,
    "reason" TEXT,
    "userAgent" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ActionLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetUser" TEXT,
    "orgId" TEXT,
    "orgName" TEXT,
    "detail" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Residence_joinCode_key" ON "Residence"("joinCode");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Logement_qrHouseCode_key" ON "Logement"("qrHouseCode");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Logement_residenceId_idx" ON "Logement"("residenceId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "User_phone_key" ON "User"("phone");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "User_role_idx" ON "User"("role");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Subscription_residenceId_key" ON "Subscription"("residenceId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Subscription_status_idx" ON "Subscription"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LogementMember_logementId_idx" ON "LogementMember"("logementId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "LogementMember_userId_logementId_key" ON "LogementMember"("userId", "logementId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Session_token_key" ON "Session"("token");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OtpCode_phone_idx" ON "OtpCode"("phone");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "scan_legacy_logementId_createdAt_idx" ON "scan_legacy"("logementId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "scan_legacy_userId_idx" ON "scan_legacy"("userId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Invitation_qrCode_key" ON "Invitation"("qrCode");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Invitation_codeSecours_key" ON "Invitation"("codeSecours");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Invitation_logementId_status_idx" ON "Invitation"("logementId", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Invitation_batchId_idx" ON "Invitation"("batchId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "VisiteurSansQr_residenceId_status_createdAt_idx" ON "VisiteurSansQr"("residenceId", "status", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "VisiteurSansQr_logementId_createdAt_idx" ON "VisiteurSansQr"("logementId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Service_category_idx" ON "Service"("category");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Service_userId_idx" ON "Service"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Announcement_residenceId_createdAt_idx" ON "Announcement"("residenceId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Report_residenceId_status_idx" ON "Report"("residenceId", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ShoppingItem_logementId_idx" ON "ShoppingItem"("logementId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Notification_userId_read_idx" ON "Notification"("userId", "read");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Espace_residenceId_idx" ON "Espace"("residenceId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Reservation_qrCode_key" ON "Reservation"("qrCode");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Reservation_espaceId_date_idx" ON "Reservation"("espaceId", "date");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Reservation_logementId_statut_idx" ON "Reservation"("logementId", "statut");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Classified_residenceId_statut_idx" ON "Classified"("residenceId", "statut");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "StaffMember_qrCode_key" ON "StaffMember"("qrCode");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "StaffMember_residenceId_idx" ON "StaffMember"("residenceId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "StaffException_staffId_date_key" ON "StaffException"("staffId", "date");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "StaffAssignment_staffId_logementId_key" ON "StaffAssignment"("staffId", "logementId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "StaffHoraire_staffId_entree_idx" ON "StaffHoraire"("staffId", "entree");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "StaffHoraire_logementId_entree_idx" ON "StaffHoraire"("logementId", "entree");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Facture_residenceId_statut_idx" ON "Facture"("residenceId", "statut");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Facture_logementId_type_mois_key" ON "Facture"("logementId", "type", "mois");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Payment_reference_key" ON "Payment"("reference");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Payment_status_idx" ON "Payment"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Payment_factureId_idx" ON "Payment"("factureId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ConciergerieDemande_residenceId_statut_idx" ON "ConciergerieDemande"("residenceId", "statut");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ConciergerieMessage_demandeId_idx" ON "ConciergerieMessage"("demandeId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CoursPrestataire_residenceId_isValidated_idx" ON "CoursPrestataire"("residenceId", "isValidated");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CoursReservation_qrCode_key" ON "CoursReservation"("qrCode");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CoursReservation_prestataireId_date_idx" ON "CoursReservation"("prestataireId", "date");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CoursReservation_logementId_idx" ON "CoursReservation"("logementId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CoursAvis_reservationId_key" ON "CoursAvis"("reservationId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CoursPack_logementId_idx" ON "CoursPack"("logementId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SosAlerte_residenceId_statut_idx" ON "SosAlerte"("residenceId", "statut");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PushSubscription_userId_idx" ON "PushSubscription"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "MaisonDevice_logementId_idx" ON "MaisonDevice"("logementId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "MaisonDevice_logementId_type_key" ON "MaisonDevice"("logementId", "type");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "MaisonEvenement_logementId_createdAt_idx" ON "MaisonEvenement"("logementId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "MaisonEvenement_residenceId_createdAt_idx" ON "MaisonEvenement"("residenceId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AssistantMessage_userId_createdAt_idx" ON "AssistantMessage"("userId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Boutique_residenceId_active_idx" ON "Boutique"("residenceId", "active");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Produit_boutiqueId_active_idx" ON "Produit"("boutiqueId", "active");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Commande_deliveryQrToken_key" ON "Commande"("deliveryQrToken");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Commande_residenceId_statut_idx" ON "Commande"("residenceId", "statut");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Commande_logementId_statut_idx" ON "Commande"("logementId", "statut");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Commande_boutiqueId_statut_idx" ON "Commande"("boutiqueId", "statut");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CommandeLigne_commandeId_idx" ON "CommandeLigne"("commandeId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CommandeRecurrente_logementId_active_idx" ON "CommandeRecurrente"("logementId", "active");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CommandeRecurrente_nextRunAt_idx" ON "CommandeRecurrente"("nextRunAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Evenement_qrToken_key" ON "Evenement"("qrToken");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Evenement_residenceId_date_idx" ON "Evenement"("residenceId", "date");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "EvenementInscription_qrCode_key" ON "EvenementInscription"("qrCode");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EvenementInscription_userId_idx" ON "EvenementInscription"("userId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "EvenementInscription_evenementId_userId_key" ON "EvenementInscription"("evenementId", "userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Groupe_residenceId_idx" ON "Groupe"("residenceId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "GroupeMembre_userId_idx" ON "GroupeMembre"("userId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "GroupeMembre_groupId_userId_key" ON "GroupeMembre"("groupId", "userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Sondage_residenceId_statut_idx" ON "Sondage"("residenceId", "statut");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SondageVote_userId_idx" ON "SondageVote"("userId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "SondageVote_sondageId_logementId_key" ON "SondageVote"("sondageId", "logementId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Vehicule_logementId_idx" ON "Vehicule"("logementId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Vehicule_residenceId_plate_key" ON "Vehicule"("residenceId", "plate");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SecuriteEvenement_residenceId_type_statut_idx" ON "SecuriteEvenement"("residenceId", "type", "statut");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SecuriteEvenement_createdAt_idx" ON "SecuriteEvenement"("createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Sejour_logementId_statut_idx" ON "Sejour"("logementId", "statut");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Sejour_ownerUserId_idx" ON "Sejour"("ownerUserId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EtatDesLieux_sejourId_idx" ON "EtatDesLieux"("sejourId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "organisations_type_idx" ON "organisations"("type");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "organisations_status_idx" ON "organisations"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "membres_organisation_userId_idx" ON "membres_organisation"("userId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "membres_organisation_organisationId_userId_key" ON "membres_organisation"("organisationId", "userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "unites_organisationId_type_idx" ON "unites"("organisationId", "type");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "scans_organisationId_sujetId_serverTime_idx" ON "scans"("organisationId", "sujetId", "serverTime");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "scans_organisationId_createdAt_idx" ON "scans"("organisationId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "scans_uniteId_serverTime_idx" ON "scans"("uniteId", "serverTime");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "invites_code_key" ON "invites"("code");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "invites_organisationId_status_idx" ON "invites"("organisationId", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "messages_vocaux_organisationId_createdAt_idx" ON "messages_vocaux"("organisationId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "reponses_vocales_messageId_idx" ON "reponses_vocales"("messageId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "annees_scolaires_organisationId_label_key" ON "annees_scolaires"("organisationId", "label");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "eleves_carteCode_key" ON "eleves"("carteCode");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "eleves_organisationId_classeId_idx" ON "eleves"("organisationId", "classeId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "personnes_autorisees_eleveId_idx" ON "personnes_autorisees"("eleveId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "tuteurs_eleveId_idx" ON "tuteurs"("eleveId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "declarations_absence_eleveId_date_key" ON "declarations_absence"("eleveId", "date");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "alertes_non_arrive_organisationId_date_statut_idx" ON "alertes_non_arrive"("organisationId", "date", "statut");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "alertes_non_arrive_eleveId_date_key" ON "alertes_non_arrive"("eleveId", "date");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "abonnements_cantine_eleveId_statut_idx" ON "abonnements_cantine"("eleveId", "statut");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "affectations_bus_busId_eleveId_key" ON "affectations_bus"("busId", "eleveId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "jours_fermeture_organisationId_startDate_idx" ON "jours_fermeture"("organisationId", "startDate");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "annonces_ecole_organisationId_createdAt_idx" ON "annonces_ecole"("organisationId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "sorties_scolaires_organisationId_date_idx" ON "sorties_scolaires"("organisationId", "date");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "sorties_participants_eleveId_idx" ON "sorties_participants"("eleveId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "sorties_participants_sortieId_eleveId_key" ON "sorties_participants"("sortieId", "eleveId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "employes_organisationId_userId_key" ON "employes"("organisationId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "affectations_employes_employeId_uniteId_key" ON "affectations_employes"("employeId", "uniteId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "indisponibilites_employes_employeId_date_key" ON "indisponibilites_employes"("employeId", "date");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "statut_boutique_jour_uniteId_date_key" ON "statut_boutique_jour"("uniteId", "date");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "periodes_paie_organisationId_mois_key" ON "periodes_paie"("organisationId", "mois");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "lignes_paie_periodeId_employeId_key" ON "lignes_paie"("periodeId", "employeId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "abonnements_org_organisationId_key" ON "abonnements_org"("organisationId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "factures_org_status_idx" ON "factures_org"("status");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "factures_org_organisationId_mois_key" ON "factures_org"("organisationId", "mois");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "org_modules_orgKey_idx" ON "org_modules"("orgKey");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "org_modules_orgKey_moduleKey_key" ON "org_modules"("orgKey", "moduleKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "module_events_orgKey_serverTime_idx" ON "module_events"("orgKey", "serverTime");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "pack_defs_slug_key" ON "pack_defs"("slug");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "pack_defs_product_idx" ON "pack_defs"("product");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "org_packs_packId_idx" ON "org_packs"("packId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "org_packs_orgKey_key" ON "org_packs"("orgKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LoginLog_orgId_createdAt_idx" ON "LoginLog"("orgId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LoginLog_userId_createdAt_idx" ON "LoginLog"("userId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ActionLog_orgId_createdAt_idx" ON "ActionLog"("orgId", "createdAt");


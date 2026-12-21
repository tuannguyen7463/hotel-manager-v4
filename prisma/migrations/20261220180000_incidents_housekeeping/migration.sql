-- AlterTable
ALTER TABLE `rooms` ADD COLUMN `notReadySince` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `incident_reports` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `category` VARCHAR(30) NOT NULL,
    `description` VARCHAR(1000) NOT NULL,
    `isUrgent` BOOLEAN NOT NULL DEFAULT false,
    `status` ENUM('NEW', 'IN_PROGRESS', 'RESOLVED', 'CANCELLED') NOT NULL DEFAULT 'NEW',
    `adminNote` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `resolvedAt` DATETIME(3) NULL,
    `userId` INTEGER NOT NULL,
    `roomId` INTEGER NOT NULL,
    `bookingId` INTEGER NOT NULL,

    INDEX `incident_reports_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `incident_reports` ADD CONSTRAINT `incident_reports_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `incident_reports` ADD CONSTRAINT `incident_reports_roomId_fkey` FOREIGN KEY (`roomId`) REFERENCES `rooms`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `incident_reports` ADD CONSTRAINT `incident_reports_bookingId_fkey` FOREIGN KEY (`bookingId`) REFERENCES `bookings`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- Nhân viên (quản trị viên hoặc lễ tân) nhập hộ khách: lưu tên người nhập
ALTER TABLE `contact_messages` ADD COLUMN `enteredBy` VARCHAR(100) NULL;
ALTER TABLE `incident_reports` ADD COLUMN `enteredBy` VARCHAR(100) NULL;
ALTER TABLE `reviews` ADD COLUMN `enteredBy` VARCHAR(100) NULL;

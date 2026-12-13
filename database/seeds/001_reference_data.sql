\set ON_ERROR_STOP on
INSERT INTO provinces(id, code, name) VALUES (1,'EC','Eastern Cape'),(2,'FS','Free State'),(3,'GP','Gauteng'),(4,'KZN','KwaZulu-Natal'),(5,'LP','Limpopo'),
  (6,'MP','Mpumalanga'),(7,'NC','Northern Cape'),(8,'NW','North West'),(9,'WC','Western Cape');
INSERT INTO job_categories(slug, name, sort_order) VALUES
 ('gardening','Gardening and Landscaping',1),('cleaning','Cleaning Services',2),('plumbing','Plumbing',3),('electrical','Electrical Work',4),('painting','Painting',5),
 ('construction','Construction Assistance',6),('moving','Moving and Delivery',7),('computer-repairs','Computer Repairs',8),('tech-support','Technical Support',9),
 ('childcare','Childcare',10),('pet-care','Pet Care',11),('handyman','Handyman Services',12),('catering','Catering',13),('events','Events and Promotions',14),
 ('general-labour','General Labour',15),('admin','Administrative Assistance',16),('other','Other Services',17);
INSERT INTO skills(name, category_id) SELECT s.n, c.id FROM (VALUES
 ('Lawn mowing','gardening'),('Garden maintenance','gardening'),('Tree pruning','gardening'),('Home cleaning','cleaning'),('Deep cleaning','cleaning'),
 ('Pipe repair','plumbing'),('Geyser installation','plumbing'),('Wiring','electrical'),('Appliance installation','electrical'),('Interior painting','painting'),
 ('Exterior painting','painting'),('Bricklaying','construction'),('Tiling','construction'),('Furniture moving','moving'),('Courier delivery','moving'),
 ('PC repair','computer-repairs'),('Laptop repair','computer-repairs'),('Network setup','tech-support'),('Software support','tech-support'),('Babysitting','childcare'),
 ('Dog walking','pet-care'),('Pet sitting','pet-care'),('General repairs','handyman'),('Assembly of furniture','handyman'),('Event catering','catering'),
 ('Event staffing','events'),('Loading and offloading','general-labour'),('Data capture','admin'),('Filing and admin','admin')) AS s(n, slug)
 JOIN job_categories c ON c.slug = s.slug;
INSERT INTO matching_config(is_active, w_skills, w_location, w_availability, w_preferences, w_experience) VALUES (true, 35, 25, 15, 15, 10);

// local answers are public on purpose: this is a dark-pattern lab, not bot protection
(() => {
    const photo = (name, label) => ({file: name + '.jpg', label});
    const originals = [
        {file: 'gorilla.jpeg', label: 'Gorilla', solution: []},
        {...photo('beans', 'Beans'), solution: []},
        {...photo('snipin', 'Snowy mountains'), solution: []},
        {...photo('traffic_terror', 'Traffic signal sculpture'),
            solution: [1, 2, 3, 4, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 18, 19, 20, 21, 22, 24, 25]}
    ];

    const galleries = [
        {
            kind: 'traffic', title: 'Traffic light check',
            prompt: 'Select all real signals which control road vehicles, including parking lot signals. Exclude railway and pedestrian-only signals and push buttons.',
            yes: [
                photo('signal-nyc', 'New York intersection signal'),
                photo('signal-pigeons', 'Birds on a signal fixture'),
                photo('signal-japan', 'Japanese intersection'),
                photo('signal-parking', 'Red and green parking signal'),
                photo('signal-singapore', 'Singapore traffic signals')
            ],
            no: [
                photo('signal-pedestrian', 'Pedestrian crossing signal'),
                photo('signal-rail', 'Railway signal'),
                photo('signal-button', 'Crossing push button')
            ]
        },
        {
            kind: 'bus', title: 'School bus check',
            prompt: 'Select real vehicles used to carry school pupils, including school minibuses. Exclude ordinary city buses and models or toys.',
            yes: [
                photo('bus-quebec', 'Quebec yellow school bus'),
                photo('bus-school-van', 'Wetherby High School minibus'),
                photo('bus-school-uk', 'British school bus')
            ],
            no: [
                photo('bus-city', 'Blue and yellow city bus'),
                photo('bus-articulated', 'Articulated city bus'),
                photo('bus-toy', 'Toy school bus')
            ]
        },
        {
            kind: 'car', title: 'Car check',
            prompt: 'Select passenger automobiles for this demo, including three-wheel cars and microcars. Exclude auto-rickshaws, tuk-tuks and golf carts.',
            yes: [
                photo('car-robin', 'Reliant Robin'),
                photo('car-morgan', 'Morgan three-wheeler'),
                photo('car-isetta', 'BMW Isetta microcar')
            ],
            no: [
                photo('car-rickshaw', 'Auto-rickshaw'),
                photo('car-tuktuk', 'Tuk-tuk'),
                photo('car-golf', 'Golf cart')
            ]
        }
    ];

    const snow = [
        {...photo('snow-barn', 'Snowy barn with added fictional observer'), solution: [26]},
        {...photo('snow-forest', 'Snowy forest with added fictional observer'), solution: [27]},
        {...photo('snow-ice', 'Snowy Icelandic landscape'), solution: []},
        {...photo('snow-tatry', 'Winter mountains'), solution: []}
    ];

    window.CaptchaData = {originals, galleries, snow};
})();

Feature: My own picture and font in a theme

  @screen @9e/add-picture-and-font
  Scenario: Add my picture and my font, and use them on the alert card
    Given I have the theme "Creeper Cosy" open
    When I choose "Pictures and fonts"
    Then the page says "A picture bigger than 1920 × 1080 is scaled down so OBS stays smooth."
    When I press "Add…"
    And I choose the file "Pink card.png"
    And I press "Add a font…"
    And I choose the file "BlockyCraft.ttf"
    Then these say:
      | what        | says        |
      | Pink card   | PNG         |
      | Pink card   | 640 × 360   |
      | BlockyCraft | TTF         |
      | BlockyCraft | 116 KB      |
    When I choose "Look"
    And I choose "Picture" for "Fill"
    And I choose "BlockyCraft" for "Font" of "Alert card"
    Then the preview draws:
      | part       | what    | is          |
      | Alert card | Picture | Pink card   |
      | Alert card | Font    | BlockyCraft |
    When I choose "Pictures and fonts"
    Then "Pink card" says "Used by Alert card"
    And "BlockyCraft" says "Used by Alert card"

  @screen @looks/remove-picture
  Scenario: Take the picture and the font out again
    Given I have the theme "Creeper Cosy", with:
      | what                 | is          |
      | Alert card's picture | Pink card   |
      | Chat's picture       | Pink card   |
      | Alert card's font    | BlockyCraft |
    And I have the theme "Creeper Cosy" open
    When I choose "Pictures and fonts"
    And I press "Remove the picture"
    Then I am asked "Remove Pink card.png?"
    When I answer "Remove"
    Then I am told "Picture removed"
    And the preview draws:
      | part       | what | is             |
      | Alert card | Fill | a plain colour |
      | Chat       | Fill | a plain colour |
    When I press "Undo"
    Then the preview draws:
      | part       | what    | is        |
      | Alert card | Picture | Pink card |
      | Chat       | Picture | Pink card |
    When I press "Remove the font"
    Then I am told "BlockyCraft removed. Alert card now uses Nunito."

  @screen @9e/bad-picture-refused
  Scenario Outline: Files a theme can't use
    Given I have the theme "Creeper Cosy", with:
      | what    | is          |
      | Picture | Pink card   |
      | Font    | BlockyCraft |
    And I have the theme "Creeper Cosy" open
    When I choose "Pictures and fonts"
    And I press "<button>"
    And I choose the file "<file>"
    Then the page says:
      | words                     |
      | "<file>" couldn't be used |
      | <reason>                  |
    When I press "Dismiss"
    Then the page doesn't say "couldn't be used"
    And the theme "Creeper Cosy" is as I left it

    Examples:
      | button              | file          | reason                                                                                                           |
      | Replace the picture | my-design.psd | It's a Photoshop file, and themes can only use PNG, JPG or WebP pictures. Save it as a PNG and add that instead. |
      | Replace the picture | wave.gif      | It's a GIF, and themes can only use PNG, JPG or WebP pictures. Save it as a PNG and add that instead.            |
      | Replace the picture | wave.svg      | It's an SVG drawing, and themes can only use PNG, JPG or WebP pictures. Save it as a PNG and add that instead.   |
      | Replace the picture | wave.heic     | It's a HEIC photo, and themes can only use PNG, JPG or WebP pictures. Save it as a PNG and add that instead.     |
      | Replace the picture | wave.apng     | It's a moving PNG, and themes can only use PNG, JPG or WebP pictures. Save it as a PNG and add that instead.     |
      | Replace the font    | blocky.woff   | It's an older WOFF font, and themes can only use TTF, OTF or WOFF2 fonts.                                        |
      | Replace the font    | blocky.ttc    | It's a font collection, and themes can only use TTF, OTF or WOFF2 fonts.                                         |

  @core @9e/big-pictures-scaled
  Scenario Outline: A very big picture is made smaller so OBS stays smooth
    Given I have the theme "Creeper Cosy"
    When I change the theme "Creeper Cosy" to have:
      | what    | is                 |
      | Picture | Castle.png, <size> |
    Then the theme "Creeper Cosy" has:
      | what    | is                 |
      | Picture | Castle.png, <kept> |

    Examples:
      | size        | kept        |
      | 1920 × 1080 | 1920 × 1080 |
      | 2560 × 1600 | 1728 × 1080 |
      | 1080 × 1920 | 1080 × 1920 |

  @core @looks/theme-keeps-its-copy
  Scenario: A theme keeps its picture when mine goes, and I can't delete the theme's from Your files
    Given I have the theme "Creeper Cosy", with:
      | what    | is                                     |
      | Picture | Pink card.png, from my Pictures folder |
    When the file "Pink card.png" can't be found
    Then the theme "Creeper Cosy" has:
      | what    | is            |
      | Picture | Pink card.png |
    When I delete the file "Pink card.png"
    Then I am told that the theme "Creeper Cosy" uses it
    And the theme "Creeper Cosy" has:
      | what    | is            |
      | Picture | Pink card.png |

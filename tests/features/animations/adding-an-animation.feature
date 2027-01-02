Feature: Adding an animation

  @screen @11/five-ways-to-add @11/from-an-example
  Scenario: Start from an example
    Given I have the folder "Base animations" open
    When I press "Add"
    Then I can press:
      | button                   |
      | Use a video              |
      | Write it in HTML         |
      | Start from one you have  |
      | Ask your AI assistant    |
      | Bring one in from a file |
    And "Goes in" is set to "Base animations"
    When I choose "Write it in HTML"
    Then I can press:
      | button          |
      | Text pop        |
      | Picture drop    |
      | Big celebration |
      | Name bar        |
      | Blank           |
    When I point at "Text pop"
    Then only "Text pop" is playing
    When I choose "Text pop"
    Then the animation "My text pop" opens
    And the preview shows "mossy_owl"
    And the animation "My text pop" has:
      | what   | is              |
      | Folder | Base animations |
    When I press "Play"
    Then only "My text pop" is playing

  @screen @animations/names-of-new-ones
  Scenario Outline: What a new one is called
    Given I have the animation "My text pop"
    And I have the folder "Base animations" open
    When I press "Add"
    And I choose "Write it in HTML"
    And I choose "<example>"
    Then the animation "<name>" opens

    Examples:
      | example         | name           |
      | Text pop        | My text pop 2  |
      | Big celebration | My celebration |
      | Name bar        | My name bar    |
      | Blank           | My animation   |

  @screen @11/into-a-theme
  Scenario: Make one that belongs to a theme, round a picture of mine
    Given I added the file "Pink card.png"
    And I have the folder "Base animations" open
    When I press "Add"
    And I set "Goes in" to "Cosy"
    And I choose "Write it in HTML"
    And I choose "Picture drop"
    Then "Choose a picture" opens
    When I choose the file "Pink card.png"
    Then the animation "My picture drop" opens
    And the preview shows "Pink card.png"
    And I can press "Cosy"
    And the animation "My picture drop" has:
      | what   | is   |
      | Folder | Cosy |

  @screen @11/from-a-video
  Scenario Outline: Start from a video or a GIF
    Given I have the file "<file>", with:
      | what   | is     |
      | Length | <long> |
    And I have the folder "Base animations" open
    When I press "Add"
    And I choose "Use a video"
    And I choose the file "<file>"
    Then the animation "<name>" opens
    And the animation "<name>" has:
      | what           | is           |
      | Made with      | Video        |
      | Where it shows | Whole screen |
      | Length         | <length>     |
    When I press "Play"
    Then only "<name>" is playing

    Examples:
      | file             | long | name         | length |
      | party-parrot.mp4 | 4 s  | Party parrot | 4 s    |
      | whole-raid.mp4   | 90 s | Whole raid   | 60 s   |
      | dancing-cat.gif  | 2 s  | Dancing cat  | 2 s    |

  @screen @11/words-for-assistant
  Scenario: Copy the words for my AI assistant
    Given my assistant isn't connected
    And I have the folder "Base animations" open
    When I press "Add"
    And I choose "Ask your AI assistant"
    Then I can't press "Copy it"
    And the page says "No assistant is connected yet. Connect one, then paste this to it."
    When I type "Falling leaves" in "What do you want?"
    And I press "Copy it"
    Then I am told "Copied"
    And I am told "Paste it to your assistant."
    And I have copied 'In ShowSteward, make a new HTML animation in the folder "Base animations": Falling leaves'

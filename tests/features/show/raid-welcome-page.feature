Feature: Choosing how raiders are welcomed

  @screen @57/page-starting-values @show/raid-welcome-has-no-clips
  Scenario: What it starts as, with nothing about clips, which it can't do yet
    Given I have just installed ShowSteward
    When I open the Raid welcome page
    Then my settings are:
      | setting                   | is                                                                   |
      | Shout them out            | on                                                                   |
      | Say hello in chat         | on                                                                   |
      | What to say               | Welcome raiders! Go and follow {raider}, who was playing {category}. |
      | Let everyone chat         | on                                                                   |
      | Minutes everyone can chat | 10 minutes                                                           |
      | Raids of at least         | 1 viewer                                                             |
      | How long the button stays | 10 minutes                                                           |
    And the page doesn't say "clip"

  @screen @57/add-detail-wrong-number
  Scenario Outline: Add a detail puts it where the cursor is
    Given "What to say" is set to "Hello and welcome!"
    And I am on the Raid welcome page
    When I put the cursor after "Hello" in "What to say"
    And I choose "<detail>" for "Add a detail"
    Then "What to say" has the words "Hello<added> and welcome!"

    Examples:
      | detail                 | added      |
      | Their name             | {raider}   |
      | What they were playing | {category} |
      | How many came          | {viewers}  |

  @core @show/details-filled-in
  Scenario Outline: The details are filled in for each raid
    Given "What to say" is set to "{raider} brought {viewers} from {category}!"
    And OtherStreamer was playing "<category>"
    And OtherStreamer raided me with 42 viewers
    When I welcome OtherStreamer
    Then ShowSteward says "<words>" in chat

    Examples:
      | category  | words                                    |
      | Minecraft | OtherStreamer brought 42 from Minecraft! |
      |           | OtherStreamer brought 42 from something! |

  @screen @show/wrong-minutes
  Scenario Outline: A number that doesn't fit is said, and stays as I typed it without counting
    Given I am on the Raid welcome page
    When I type "<typed>" in "Minutes everyone can chat"
    And I press the key "Enter"
    Then the page says "<words>"
    And "Minutes everyone can chat" has the words "<typed>"
    And ShowSteward isn't asked to do anything

    Examples:
      | typed | words                        |
      | 90    | Choose from 1 to 60 minutes. |
      | 0     | Choose from 1 to 60 minutes. |
      | ten   | Type a number of minutes.    |

  @screen @show/raid-welcome-saves-as-i-go @show/hello-needs-words
  Scenario: A change is kept when I close the Studio straight after, but not a hello without words
    Given I am on the Raid welcome page
    When I type "1" in "Minutes everyone can chat"
    And I close the Studio
    And I open the Raid welcome page
    Then "Minutes everyone can chat" has the words "1"
    When I clear "What to say"
    And I press the key "Tab"
    Then the page says "Say something in the hello, or switch it off."
    When I open the Schedule page
    And I answer "Leave anyway"
    And I open the Raid welcome page
    Then "What to say" has the words "Welcome raiders! Go and follow {raider}, who was playing {category}."

Feature: Trying one part

  Background:
    Given OBS is connected
    And the part "Starting soon" does:
      | what                   | is             |
      | Switch scene           | Starting soon  |
      | Send a message in chat | We start soon! |

  @core @52/try-this-part @show/try-part-lists-every-twitch-change
  Scenario: Try this part does OBS for real, and only lists what goes to Twitch
    Given I am not live
    And I have the rule "New title", which changes my title
    And the part "Starting soon" also does:
      | what                    | is                                 |
      | Title and category      | Building the nether hub, Minecraft |
      | Turn shield mode on or off |                                 |
      | Run a command or a rule | New title                          |
    When I press "Try this part"
    Then the scene on air is "Starting soon"
    And the list of what it did has:
      | what                                                                        | how it went |
      | Switch OBS to "Starting soon"                                               | done        |
      | Send in chat: "We start soon!"                                              | not sent    |
      | Change the title to "Building the nether hub" and the category to Minecraft | not sent    |
      | Turn shield mode on or off                                                  | not sent    |
      | Run "New title"                                                             | not sent    |
    And nothing is said in chat
    And nothing is sent to Twitch

  @core @show/try-part-while-live
  Scenario: While I am live it asks first, and still sends nothing
    Given I am live
    When I press "Try this part"
    Then I am asked "You're live. Try this part anyway?"
    And nothing changes in OBS
    When I answer "Not now"
    Then nothing changes in OBS
    When I press "Try this part"
    And I answer "Try it"
    Then the scene on air is "Starting soon"
    And nothing is said in chat

  @core @show/try-part-says-what-failed
  Scenario: It says what didn't work
    Given the scene "Starting soon" is deleted in OBS
    When I press "Try this part"
    Then the list of what it did has:
      | what                          | how it went | why                                                                                                                                                        |
      | Switch OBS to "Starting soon" | didn't work | ShowSteward could not switch the scene. OBS has no scene called "Starting soon"; it may have been renamed or removed. Choose the scene again in this part. |

  @core @show/no-try-during-panic @show/panic-stops-a-try
  Scenario: Panic stops a try half way, and no part can be tried while it is on
    Given my panic button switches to the scene "BRB"
    And the part "Starting soon" does:
      | what          | is            |
      | Wait a moment | 5 seconds     |
      | Switch scene  | Starting soon |
    When I press "Try this part"
    And I set off panic
    And 5 seconds pass
    Then the scene on air is "BRB"
    And I am told "The panic button stopped it."
    When I press "Try this part"
    Then I am told "The panic button is on. Undo it first."
    And the scene on air is "BRB"

  @screen @show/try-part-with-another-unfinished
  Scenario: Something unfinished in another part doesn't stop the try
    Given the part "Chat" has a message with no words yet
    And I have the part "Starting soon" open
    When I press "Try this part"
    Then the list "What it did" has:
      | what                           |
      | Switch OBS to "Starting soon"  |
      | Send in chat: "We start soon!" |

  @by-hand @to-build @show/try-part-in-my-own-obs
  Scenario: A part with music and an animation, in my own OBS
    Given a part switches the scene, starts a playlist and plays an animation
    When I press "Try this part"
    Then I see the scene and the animation in OBS, and hear the music

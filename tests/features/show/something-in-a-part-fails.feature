Feature: When something in a part doesn't work

  Background:
    Given my show "Friday" has the parts:
      | part          | scene         | says       |
      | Starting soon | Starting soon |            |
      | Chat          | Chat          | Hello!     |
      | Gameplay      | Gameplay      | Game time! |

  Rule: A scene that is gone

    @core @52/scene-gone @show/scene-renamed-while-closed
    Scenario: A renamed scene is followed, also when ShowSteward was closed
      When I rename the scene "Gameplay" to "Main game" in OBS
      Then the part "Gameplay" switches to the scene "Main game"
      When I close ShowSteward
      And I rename the scene "Main game" to "Big game" in OBS
      And I start ShowSteward
      Then the part "Gameplay" switches to the scene "Big game"

    @screen @show/studio-says-scene-is-gone
    Scenario: The Studio says when a scene is gone, with Choose a scene
      Given I have the show "Friday" open
      When the scene "Gameplay" is deleted in OBS
      Then "Gameplay" says 'No scene "Gameplay" in OBS now'
      And I can press "Choose a scene"
      When I open the part "Gameplay"
      Then the page says 'There is no "Gameplay" in OBS now. Choose another.'

    @core @show/gone-scene-during-the-show @show/try-the-scene-again
    Scenario: During the show the rest is still done, and Try again works once the scene is there
      Given the scene "Gameplay" is deleted in OBS
      And the show is in the part "Chat"
      When I press "Next"
      Then the show is in the part "Gameplay"
      And the scene on air is "Chat"
      And the show says this didn't work:
        | what                     | button    |
        | The scene didn't change. | Try again |
      And ShowSteward says "Game time!" in chat
      When I add the scene "Gameplay" in OBS
      And I press "Try again"
      Then the scene on air is "Gameplay"
      And the show says nothing went wrong
      And ShowSteward has said "Game time!" in chat 1 time

  Rule: Anything else

    @core @52/what-did-not-work @show/rest-of-the-part-is-done
    Scenario Outline: It says what didn't work, with the one button that helps, and does the rest of the part
      Given I have the rule "Greet"
      And the part "Chat" does:
        | what         | is   |
        | <does>       | <is> |
        | Switch scene | Chat |
      And <what is wrong>
      When the show moves on to the part "Chat"
      Then the show says this didn't work:
        | what   | why   | button   |
        | <what> | <why> | <button> |
      And the scene on air is "Chat"
      And nothing is said in chat

      Examples:
        | does                    | is                         | what is wrong                                | what                                  | why                                                                                                                  | button             |
        | Send a message in chat  | Hello!                     | Twitch refuses, as "msg_rejected"            | The chat message wasn't sent.         | Twitch did not post the message because Twitch rejected the message.                                                 | Try again          |
        | Category                | Minecraft                  | Twitch has not let ShowSteward "Stream info" | The category didn't change.           | ShowSteward does not have Twitch's permission to change your stream info yet. Choose Allow on Twitch in Connections. | Allow it on Twitch |
        | Title and category      | Catching up, Just Chatting | Twitch can't be reached                      | The title and category didn't change. | Twitch could not be reached, so it did not change the title and category.                                             | Try again          |
        | Run a command or a rule | Greet                      | the rule "Greet" is off                      | The rule didn't run.                  | "Greet": Turned off.                                                                                                 | Try again          |
        | Run a command or a rule | Greet                      | I deleted the rule "Greet"                   | The rule didn't run.                  | The rule it runs no longer exists.                                                                                   | Open the part      |

    @screen @show/panel-says-the-rest-was-done @show/allow-then-try-again
    Scenario: The panel says that the rest was done, and Try again comes once I have allowed it
      Given the show says this didn't work:
        | what                          | why                                                                                                                  | button             |
        | The chat message wasn't sent. | Twitch did not post the message because Twitch rejected the message.                                                 | Try again          |
        | The category didn't change.   | ShowSteward does not have Twitch's permission to change your stream info yet. Choose Allow on Twitch in Connections. | Allow it on Twitch |
        | The rule didn't run.          | The rule it runs no longer exists.                                                                                   | Open the part      |
      When I open the dashboard
      Then the Running order panel says:
        | words                                                                                                                                            |
        | The chat message wasn't sent. Twitch did not post the message because Twitch rejected the message.                                               |
        | The category didn't change. ShowSteward does not have Twitch's permission to change your stream info yet. Choose Allow on Twitch in Connections. |
        | The rest of this part was done.                                                                                                                  |
      When I press "Allow it on Twitch"
      And I let ShowSteward "Stream info" on Twitch
      Then I can press "Try again: The category didn't change."
      When I press "Open the part"
      Then the Studio is open at "Running order, Chat"

    @core @show/title-and-category-in-one-go @show/title-without-its-category
    Scenario Outline: A refused title keeps the category back too, but not the other way round
      Given my title is "Building"
      And my category is "Minecraft"
      And the part "Chat" does:
        | what               | is                         |
        | Title and category | Catching up, Just Chatting |
      And Twitch refuses the new "<one>"
      When the show moves on to the part "Chat"
      Then the show says this didn't work:
        | what   |
        | <what> |
      And my title is "<title>"
      And my category is "Minecraft"

      Examples:
        | one      | what                                  | title       |
        | title    | The title and category didn't change. | Building    |
        | category | The category didn't change.           | Catching up |

    @core @show/failed-message-on-the-way-back
    Scenario Outline: Going back sends a message again only when it was surely not sent
      Given <what Twitch does>
      And the show is in the part "Chat"
      When Twitch answers again
      And I press "Next"
      And I press "Back"
      Then ShowSteward has said "Hello!" in chat <times> times

      Examples:
        | what Twitch does                  | times |
        | Twitch refuses, as "msg_rejected" | 1     |
        | Twitch doesn't answer             | 0     |

    @core @show/try-again-for-a-message-that-may-be-sent
    Scenario: Try again sends a message that may have been sent, as I asked for it
      Given Twitch doesn't answer
      When the show moves on to the part "Chat"
      Then the show says this didn't work:
        | what                          | button    |
        | The chat message wasn't sent. | Try again |
      When Twitch answers again
      And I press "Try again"
      Then ShowSteward says "Hello!" in chat
      And the show says nothing went wrong

    @by-hand @to-build @show/real-twitch-permission-taken-away
    Scenario: Allowing it on the real Twitch puts it right
      Given I took away ShowSteward's permission to change my category on Twitch's own page
      When the show reaches a part that sets my category
      And I press "Allow it on Twitch", allow it, and press "Try again"
      Then my category changes on Twitch

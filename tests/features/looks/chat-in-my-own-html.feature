Feature: My chat, drawn with my own HTML

  Background:
    Given the theme "My Marquee" is on stream

  @screen @86/chat-look
  Scenario: Try any kind of message on my chat's HTML, never with my viewers in it
    When I open the HTML of "Chat" in "My Marquee"
    Then the preview shows "3 made-up messages, the newest DeeDeeBricks: are we doing the nether tonight?"
    When Kettle_Kat says "hello" in chat
    And I press "Chat message"
    Then the preview shows "4 made-up messages, the newest mossy_owl: this is the cosiest stream"
    And the preview doesn't show "Kettle_Kat"
    When I press "A mod's message"
    Then the preview shows "5 made-up messages, the newest PixelWarden: the plan is in the pinned message"
    When I press "A very long message"
    Then the preview shows "6 made-up messages, the newest Rookwood: it's Create with a few extras"
    When I press "A message is removed"
    Then the preview shows "5 made-up messages, the newest PixelWarden: the plan is in the pinned message"
    And nothing is saved

  @screen @looks/what-chat-gives @looks/try-theme-style-on-html
  Scenario: Beside my chat's HTML are its values, and a style to try that leaves my theme alone
    Given the HTML of "Chat" is open in the theme "My Marquee"
    When I open "Values"
    Then the values say:
      | value             | what it is                                          |
      | each="message"    | Repeats this piece of HTML for each message on show |
      | {name}            | Who said it                                         |
      | {message}         | What they said, with emotes as pictures             |
      | .mod              | On a moderator's message                            |
      | --name-colour     | The viewer's own colour on Twitch                   |
      | data-newest="top" | On the widget when the newest message is at the top |
    When I open "This theme's style"
    And I choose "Try #6fd8ee"
    Then the preview shows "the colour #6fd8ee"
    When I choose "150%" for "Text size"
    Then the preview shows "text at 150%"
    When I choose "Typewriter" for "Font"
    Then the preview shows "the font Typewriter"
    And the theme "My Marquee" is as I left it
    And nothing is saved

  @screen @looks/built-in-chat-shows-real-chat
  Scenario: With a built-in theme the chat box's settings show my real chat
    Given I have the widget "Chat"
    And Kettle_Kat said "hello" in chat
    When I put the theme "Neon" on stream
    And I open the settings of the widget "Chat"
    And I press "Look closer"
    Then the preview shows "hello"
    And I can press "Add sample lines"

  @screen @real-overlay @looks/older-messages-leaving-is-no-fault
  Scenario: The checks mind when the newest message is cut off, not when older ones leave
    Given the HTML of "Chat" is open in the theme "My Marquee"
    When I press "A very long message"
    And I open "Checks"
    Then the page doesn't say "Bigger than its box"
    When I change the HTML of "Chat" in "My Marquee" to "lines 30 px taller than the box"
    Then the checks say "Bigger than its box: 30 px cut off"

  @screen @looks/mods-stand-out-in-my-chat
  Scenario: My style for moderators is on a moderator's message alone
    Given in the theme "My Marquee", "Chat" is drawn with "a gold edge on .mod"
    When ModMina says "hello" in chat
    And Kettle_Kat says "hi" in chat
    Then on stream, "hello" has "a gold edge"
    And on stream, "hi" doesn't have "a gold edge"

  @screen @86/chat-box-look-page @looks/removed-message-goes-from-my-html
  Scenario: My HTML takes over a chat that is going on, and what a moderator removes goes at once
    Given I have the widget "Chat", with:
      | what         | is           |
      | Name colours | Viewer's own |
    And my overlay is open in OBS
    And Kettle_Kat said "first" in chat
    And Rookwood said "second" in chat
    When I change the HTML of "Chat" in "My Marquee" to "a red chat"
    And I save the theme "My Marquee"
    Then on stream, "Chat" is drawn with "a red chat"
    And on stream, "Chat" has:
      | line   |
      | first  |
      | second |
    And on stream, nothing moves in "Chat"
    When Kettle_Kat says "hello" in chat
    Then on stream, "hello" is from Kettle_Kat, in their own colour
    When ModMina deletes "hello" from my chat
    Then on stream, "Chat" has:
      | line   |
      | first  |
      | second |
    When ModMina times Kettle_Kat out
    Then on stream, "Chat" has:
      | line   |
      | second |
    When ModMina clears the chat
    And Rookwood says "third" in chat
    Then on stream, "Chat" has:
      | line  |
      | third |

  @screen @real-overlay @looks/chat-emotes-and-pictures
  Scenario Outline: Emotes in my own chat HTML
    Given my theme "My Marquee" has my own HTML for "Chat"
    And the picture of the emote "Kappa" "<picture>"
    When Kettle_Kat says "Kappa" in chat
    Then on stream, "Chat" has "<what>"

    Examples:
      | picture            | what                                    |
      | arrives            | the picture                             |
      | hasn't arrived yet | the word Kappa, until the picture comes |
      | is a moving one    | the picture, moving                     |
      | never arrives      | the word Kappa                          |
      | is far too big     | the word Kappa                          |

  @screen @real-overlay @looks/newest-on-top-in-my-html
  Scenario Outline: My HTML follows where I want the newest message
    Given in the theme "My Marquee", "Chat" is drawn with "the newest message where I want it"
    And "Direction" is set to "<direction>"
    When more messages come than fit in the chat box
    Then on stream, the newest message is whole at the "<end>"
    And on stream, older messages are cut off at the "<other end>"

    Examples:
      | direction            | end    | other end |
      | Newest at the bottom | bottom | top       |
      | Newest at the top    | top    | bottom    |
